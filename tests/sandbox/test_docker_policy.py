"""Opt-in regression and red-team attack suite for the dedicated Docker executor."""
import json
import os
from pathlib import Path
import sys
import tempfile
import unittest
import uuid


ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "oj-code-sandbox"))

from languages import TOOLCHAINS
from metering import CGROUP
from runner import DockerRunner, LABEL, image_registry, validate


class ObservedRunner(DockerRunner):
    def __init__(self, *args):
        super().__init__(*args)
        self.containers = []

    def docker(self, *args, **kwargs):
        result = super().docker(*args, **kwargs)
        if args[0] == "create":
            name = args[args.index("--name") + 1]
            self.containers.append(json.loads(super().docker("inspect", name).stdout)[0])
        return result


@unittest.skipUnless(os.environ.get("OJ_SANDBOX_POLICY_IMAGES"), "本机 Docker 验收需配置固定镜像摘要")
class DockerPolicyTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.work = tempfile.TemporaryDirectory(prefix="oj-policy-")
        cls.addClassCleanup(cls.work.cleanup)
        cls.images = image_registry(json.loads(Path(os.environ["OJ_SANDBOX_POLICY_IMAGES"]).read_text()))
        cls.runner = ObservedRunner(cls.images, "/var/run/docker.sock", "qa-" + uuid.uuid4().hex[:12],
                                    Path(cls.work.name), Path(os.environ["OJ_SANDBOX_POLICY_LAUNCHER"]).resolve())
        cls.runner.sweep()
        cls.runner.verify_measurement()

    def setUp(self):
        self.runner.containers.clear()
        self.addCleanup(self.assert_clean)

    def assert_clean(self):
        containers = self.runner.docker("ps", "-aq", "--filter", f"label={LABEL}={self.runner.worker}")
        self.assertFalse(containers.stdout.strip(), "Worker left a container behind")
        self.assertFalse(list(Path(self.work.name).glob("job-*")), "Worker left a job directory behind")
        prefix = self.runner.meter_prefix
        groups = (CGROUP / f"{prefix}.slice").glob(f"{prefix}-*.slice")
        self.assertFalse(list(groups), "Worker left a job cgroup behind")
        self.assertFalse(self.runner.cleanup_failed.is_set())

    def run_program(self, language, file, inputs, limit, memory_kib=131072):
        digest = next(digest for lang, digest in self.images if lang == language)
        source = (Path(__file__).with_name("fixtures") / file).read_text()
        payload = {
            "submitId": "1", "generation": 1, "code": source, "language": language, "imageDigest": digest,
            "inputs": inputs, "timeLimitMs": limit, "memoryLimitKiB": memory_kib, "executionBudgetMs": 60000,
        }
        validate(payload, self.images)
        return self.runner.execute(payload)

    def assert_container_policy(self, container):
        config = container["HostConfig"]
        self.assertEqual(container["Config"]["User"], "65532:65532")
        self.assertEqual(config["NetworkMode"], "none")
        self.assertEqual(config["IpcMode"], "none")
        self.assertFalse(config["Privileged"])
        self.assertIsNone(config["CapAdd"])
        self.assertIn("ALL", config["CapDrop"])
        self.assertIn("no-new-privileges", config["SecurityOpt"])
        self.assertTrue(config["ReadonlyRootfs"])
        self.assertEqual(config["PidsLimit"], 64)
        self.assertEqual(config["NanoCpus"], 1_000_000_000)
        self.assertGreater(config["Memory"], 0)
        self.assertEqual(config["Memory"], config["MemorySwap"])
        self.assertEqual(config["LogConfig"]["Type"], "none")
        self.assertEqual(set(config["Tmpfs"]), {"/tmp", "/work"})
        for options in config["Tmpfs"].values():
            self.assertTrue({"noexec", "nosuid", "nodev"}.issubset(options.split(",")))
        mounts = {mount["Destination"]: mount for mount in container["Mounts"] if mount["Type"] == "bind"}
        expected = {"/source", "/artifacts", "/oj-launcher"} if config["CgroupParent"] else {"/source"}
        self.assertEqual(set(mounts), expected)
        self.assertTrue(all(not mount["RW"] for mount in mounts.values()))

    def test_normal_programs_across_toolchains(self):
        languages = sorted({lang for lang, _ in self.images})
        for language in languages:
            with self.subTest(language=language):
                self.runner.containers.clear()
                inputs = ["alpha\n", "中文 beta\n"]
                result = self.run_program(language, TOOLCHAINS[language].source, inputs, 2000)
                self.assertEqual(result["outcome"], "COMPLETED")
                self.assertEqual(len(result["cases"]), len(inputs))
                for item, expected in zip(result["cases"], inputs, strict=True):
                    self.assertEqual((item["terminationReason"], item["exitCode"], item["output"]),
                                     ("EXITED", 0, expected))
                    self.assertGreater(item["memoryKiB"], 0)
                self.assertEqual(len(self.runner.containers), 3)
                for container in self.runner.containers:
                    self.assert_container_policy(container)
                self.assert_clean()

    def test_bounded_wait_obeys_runtime_deadline(self):
        if not any(lang == "python" for lang, _ in self.images):
            self.skipTest("需要 Python 镜像")
        result = self.run_program("python", "bounded_wait.py", [""], 100)
        self.assertEqual(result["outcome"], "COMPLETED")
        item, = result["cases"]
        self.assertEqual((item["terminationReason"], item["exitCode"], item["output"]), ("TIMEOUT", None, None))
        for container in self.runner.containers:
            self.assert_container_policy(container)

    def test_fork_bomb_pids_limit_enforced_and_cleaned(self):
        if not any(lang == "python" for lang, _ in self.images):
            self.skipTest("需要 Python 镜像")
        py_result = self.run_program("python", "fork_bomb.py", [""], 2000)
        self.assertEqual(py_result["outcome"], "COMPLETED")
        py_case, = py_result["cases"]
        self.assertEqual(
            (py_case["terminationReason"], py_case["exitCode"], py_case["output"]),
            ("EXITED", 0, "FORK_BLOCKED\n"),
        )
        for container in self.runner.containers:
            self.assert_container_policy(container)
        self.assert_clean()

        if any(lang == "c" for lang, _ in self.images):
            self.runner.containers.clear()
            c_result = self.run_program("c", "fork_bomb.c", [""], 150)
            self.assertEqual(c_result["outcome"], "COMPLETED")
            c_case, = c_result["cases"]
            self.assertEqual(
                (c_case["terminationReason"], c_case["exitCode"], c_case["output"]),
                ("TIMEOUT", None, None),
            )
            for container in self.runner.containers:
                self.assert_container_policy(container)
            self.assert_clean()

    def test_memory_bomb_triggers_oom_termination(self):
        if not any(lang == "python" for lang, _ in self.images):
            self.skipTest("需要 Python 镜像")
        result = self.run_program("python", "oom_bomb.py", [""], 3000, memory_kib=65536)
        self.assertEqual(result["outcome"], "COMPLETED")
        item, = result["cases"]
        self.assertEqual((item["terminationReason"], item["exitCode"], item["output"]), ("OOM", None, None))
        for container in self.runner.containers:
            self.assert_container_policy(container)

    def test_stdout_flood_triggers_output_limit(self):
        if not any(lang == "python" for lang, _ in self.images):
            self.skipTest("需要 Python 镜像")
        result = self.run_program("python", "output_flood.py", [""], 2000)
        self.assertEqual(result["outcome"], "COMPLETED")
        item, = result["cases"]
        self.assertEqual((item["terminationReason"], item["exitCode"], item["output"]), ("OUTPUT_LIMIT", None, None))
        for container in self.runner.containers:
            self.assert_container_policy(container)

    def test_container_escape_and_isolation_probes_blocked(self):
        if not any(lang == "python" for lang, _ in self.images):
            self.skipTest("需要 Python 镜像")
        result = self.run_program("python", "escape_probe.py", [""], 2000)
        self.assertEqual(result["outcome"], "COMPLETED")
        item, = result["cases"]
        self.assertEqual((item["terminationReason"], item["exitCode"]), ("EXITED", 0))
        probe = json.loads(item["output"])
        self.assertEqual(
            probe,
            {
                "artifacts": "BLOCKED",
                "cap_eff": "0000000000000000",
                "network": "BLOCKED",
                "no_new_privs": "1",
                "rootfs": "BLOCKED",
                "setuid0": "BLOCKED",
                "shadow": "BLOCKED",
                "source": "BLOCKED",
                "tmp_noexec": "BLOCKED",
                "uid": 65532,
            },
        )
        for container in self.runner.containers:
            self.assert_container_policy(container)

    def test_compile_secret_include_rejected_without_leak(self):
        if not any(lang == "cpp" for lang, _ in self.images):
            self.skipTest("需要 C++ 镜像")
        result = self.run_program("cpp", "compile_include_secret.cpp", [""], 2000)
        self.assertEqual(result, {"outcome": "COMPILE_REJECTED", "reason": "SOURCE_ERROR"})
        self.assertNotIn("root:", json.dumps(result))
        self.assertEqual(len(self.runner.containers), 1)
        self.assert_container_policy(self.runner.containers[0])
