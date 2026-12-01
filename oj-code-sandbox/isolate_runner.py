"""Lightweight IOI isolate (namespaces + seccomp + cgroup v2) sandbox backend."""
import logging
import os
import queue
import shutil
import subprocess
import tempfile
import threading
import time
from pathlib import Path

from languages import TOOLCHAINS

KIB = 1024
OUTPUT_LIMIT = 64 * KIB
SUPPORTED_LANGUAGES = ("python", "java", "c", "cpp", "go")


class IsolateRunner:
    """Drop-in lightweight alternative to DockerRunner backed by IOI isolate + cgroup v2."""

    def __init__(self, images, worker, work, slots=4, binary="/usr/local/bin/isolate",
                 java_home=None, go_cache="/var/local/lib/isolate-gocache"):
        self.images = images
        self.worker = worker
        self.work = Path(work)
        self.binary = binary
        self.java_home = java_home or os.environ.get("JAVA_HOME", "")
        self.go_cache = go_cache
        self.cleanup_failed = threading.Event()
        self._boxes = queue.Queue()
        self._box_count = max(8, slots * 2)
        for box_id in range(self._box_count):
            self._boxes.put(box_id)

    def _run_isolate(self, args, timeout=15):
        return subprocess.run(
            [self.binary, *args],
            stdin=subprocess.DEVNULL,
            capture_output=True,
            timeout=timeout,
            check=False,
        )

    def sweep(self):
        for box_id in range(self._box_count):
            self._run_isolate(["--cg", f"--box-id={box_id}", "--cleanup"], timeout=5)
        self._sweep_work_dir()
        self.cleanup_failed.clear()

    def _sweep_work_dir(self):
        if not self.work.is_dir():
            return
        for entry in self.work.iterdir():
            name = entry.name
            if name.startswith(("probe-meta-", "compile-meta-", "run-meta-")) and entry.is_file():
                entry.unlink(missing_ok=True)
            elif name.startswith("go-ovl-") and entry.is_dir():
                merged = entry / "merged"
                if merged.is_dir():
                    subprocess.run(["umount", "-l", str(merged)], check=False, capture_output=True, timeout=5)
                shutil.rmtree(entry, ignore_errors=True)

    def verify_measurement(self):
        box_id = self._boxes.get()
        try:
            init = self._run_isolate(["--cg", f"--box-id={box_id}", "--init"], timeout=5)
            if init.returncode != 0:
                raise RuntimeError(f"isolate --init failed: {init.stderr.decode('utf-8', 'replace')}")
            with tempfile.NamedTemporaryFile(dir=self.work, prefix="probe-meta-", delete=False) as mf:
                meta_path = Path(mf.name)
            try:
                res = self._run_isolate([
                    "--cg", f"--box-id={box_id}", "--processes=16", "--cg-mem=65536",
                    "--time=2", "--wall-time=4", f"--meta={meta_path}",
                    "--run", "--", "/bin/true",
                ], timeout=8)
                meta = self._parse_meta(meta_path)
                if res.returncode != 0 or "cg-mem" not in meta:
                    raise RuntimeError(f"isolate cgroup v2 memory probe failed: meta={meta}")
            finally:
                meta_path.unlink(missing_ok=True)
        finally:
            self._run_isolate(["--cg", f"--box-id={box_id}", "--cleanup"], timeout=5)
            self._boxes.put(box_id)

    @staticmethod
    def _parse_meta(path):
        result = {}
        if not path.is_file():
            return result
        for line in path.read_text(encoding="utf-8", errors="replace").splitlines():
            if ":" in line:
                k, v = line.split(":", 1)
                result[k.strip()] = v.strip()
        return result

    def _compile_command(self, language, box_id, cmeta_path, go_cache_mount=None):
        if language == "python":
            return [
                "--cg", f"--box-id={box_id}", "--processes=16", "--cg-mem=262144",
                "--time=5", "--wall-time=10", f"--meta={cmeta_path}",
                "--run", "--", "/usr/bin/python3", "-I", "-B", "-c",
                "import pathlib, sys\ntry:\n compile(pathlib.Path('main.py').read_bytes(),'main.py','exec')\n"
                "except (SyntaxError, ValueError):\n sys.exit(42)",
            ]
        if language == "java":
            if not self.java_home:
                raise RuntimeError("JAVA_HOME is required for java in IsolateRunner")
            return [
                "--cg", f"--box-id={box_id}", "--processes=64", "--cg-mem=524288",
                "--time=8", "--wall-time=12", f"--meta={cmeta_path}",
                f"--dir=/opt/jdk={self.java_home}",
                "--run", "--", "/opt/jdk/bin/javac", "-proc:none", "-J-Xmx128m",
                "-d", ".", "Main.java",
            ]
        if language == "c":
            return [
                "--cg", f"--box-id={box_id}", "--processes=32", "--cg-mem=524288",
                "--time=8", "--wall-time=12", "--fsize=32768", f"--meta={cmeta_path}",
                "--env=PATH=/usr/bin:/bin",
                "--run", "--", "/usr/bin/gcc", "-std=c17", "-O2", "-pipe",
                "main.c", "-o", "program", "-lm",
            ]
        if language == "cpp":
            return [
                "--cg", f"--box-id={box_id}", "--processes=32", "--cg-mem=524288",
                "--time=8", "--wall-time=12", "--fsize=32768", f"--meta={cmeta_path}",
                "--env=PATH=/usr/bin:/bin",
                "--run", "--", "/usr/bin/g++", "-std=c++17", "-O2", "-pipe",
                "main.cpp", "-o", "program",
            ]
        if language == "go":
            args = [
                "--cg", f"--box-id={box_id}", "--processes=64", "--cg-mem=524288",
                "--time=10", "--wall-time=15", "--fsize=65536", f"--meta={cmeta_path}",
                "--env=PATH=/usr/bin:/bin",
                "--env=CGO_ENABLED=0", "--env=GOMAXPROCS=1", "--env=GOPATH=/tmp/gopath",
                "--env=HOME=/tmp", "--env=GOENV=off", "--env=GOTOOLCHAIN=local",
                "--env=GOPROXY=off", "--env=GOSUMDB=off", "--env=GOWORK=off",
            ]
            if go_cache_mount is not None:
                args.append(f"--dir=/opt/oj-go-cache={go_cache_mount}:rw")
                args.append("--env=GOCACHE=/opt/oj-go-cache")
            else:
                args.append("--env=GOCACHE=/tmp/gocache")
            args.extend([
                "--run", "--", "/usr/bin/go", "build", "-p=1", "-buildvcs=false",
                "-trimpath", "-ldflags=-s -w", "-o", "program", "main.go",
            ])
            return args
        raise ValueError(f"Unsupported language for IsolateRunner: {language}")

    def _run_command(self, language, mem_kib):
        if language == "python":
            return ["--run", "--", "/usr/bin/python3", "-I", "-B", "main.py"]
        if language == "java":
            heap = max(32, mem_kib * 70 // (100 * KIB))
            return [
                f"--dir=/opt/jdk={self.java_home}",
                "--run", "--", "/opt/jdk/bin/java",
                f"-Xmx{heap}m", "-XX:+UseSerialGC", "-XX:ActiveProcessorCount=1",
                "-cp", ".", "Main",
            ]
        if language in ("c", "cpp", "go"):
            return ["--run", "--", "./program"]
        raise ValueError(f"Unsupported language for IsolateRunner: {language}")

    def execute(self, payload):
        started = time.monotonic()
        language = payload["language"]
        if language not in SUPPORTED_LANGUAGES:
            raise ValueError(f"IsolateRunner supports {SUPPORTED_LANGUAGES}, got {language}")
        tool = TOOLCHAINS[language]
        box_id = self._boxes.get()
        try:
            init = self._run_isolate(["--cg", f"--box-id={box_id}", "--init"], timeout=5)
            if init.returncode != 0:
                raise RuntimeError("isolate --init failed")
            box_dir = Path(init.stdout.decode("utf-8").strip()) / "box"
            source_file = box_dir / tool.source
            source_file.write_bytes(payload["code"].encode("utf-8"))
            source_file.chmod(0o444)

            # 1. Compile / syntax-check phase
            compile_start = time.monotonic()
            with tempfile.NamedTemporaryFile(dir=self.work, prefix="compile-meta-", delete=False) as mf:
                cmeta_path = Path(mf.name)
            go_ovl_dir = None
            go_merged = None
            try:
                if language == "go" and self.go_cache and Path(self.go_cache).is_dir():
                    go_ovl_dir = Path(tempfile.mkdtemp(dir=self.work, prefix="go-ovl-"))
                    upper = go_ovl_dir / "upper"
                    work_ovl = go_ovl_dir / "work"
                    merged = go_ovl_dir / "merged"
                    for d in (upper, work_ovl, merged):
                        d.mkdir(mode=0o777)
                    subprocess.run(
                        ["mount", "-t", "overlay", "overlay",
                         "-o", f"lowerdir={self.go_cache},upperdir={upper},workdir={work_ovl}",
                         str(merged)],
                        check=True, capture_output=True, timeout=5,
                    )
                    os.chmod(merged, 0o777)
                    go_merged = merged
                compile_cmd = self._compile_command(language, box_id, cmeta_path, go_cache_mount=go_merged)
                cres = self._run_isolate(compile_cmd, timeout=18)
                cmeta = self._parse_meta(cmeta_path)
            finally:
                cmeta_path.unlink(missing_ok=True)
                if go_merged is not None:
                    subprocess.run(["umount", "-l", str(go_merged)], check=False, capture_output=True, timeout=5)
                if go_ovl_dir is not None:
                    import shutil
                    shutil.rmtree(go_ovl_dir, ignore_errors=True)
            compile_ms = round((time.monotonic() - compile_start) * 1000)

            if cmeta.get("status") == "TO" or cmeta.get("cg-oom-killed") == "1":
                return {"outcome": "COMPILE_REJECTED", "reason": "RESOURCE_LIMIT"}
            go_trim_only = (
                language == "go"
                and (box_dir / "program").is_file()
                and b"failed to trim cache" in cres.stderr
            )
            if cres.returncode != 0 and not go_trim_only:
                return {"outcome": "COMPILE_REJECTED", "reason": "SOURCE_ERROR"}

            # 2. Execute test cases
            time_limit_s = max(0.05, payload["timeLimitMs"] / 1000.0)
            wall_limit_s = max(1.0, time_limit_s * 2.0 + 0.5)
            mem_kib = payload["memoryLimitKiB"]
            results = []
            cases_start = time.monotonic()

            for index, value in enumerate(payload["inputs"]):
                in_file = box_dir / "input.txt"
                out_file = box_dir / "output.txt"
                err_file = box_dir / "error.txt"
                in_file.write_bytes(value.encode("utf-8"))
                out_file.unlink(missing_ok=True)
                err_file.unlink(missing_ok=True)
                with tempfile.NamedTemporaryFile(dir=self.work, prefix="run-meta-", delete=False) as mf:
                    rmeta_path = Path(mf.name)
                try:
                    run_args = [
                        "--cg", f"--box-id={box_id}", "--processes=64",
                        f"--cg-mem={mem_kib}", f"--time={time_limit_s:.3f}",
                        f"--wall-time={wall_limit_s:.3f}", "--fsize=65",
                        "--stdin=input.txt", "--stdout=output.txt", "--stderr=error.txt",
                        f"--meta={rmeta_path}",
                    ]
                    run_args.extend(self._run_command(language, mem_kib))
                    self._run_isolate(run_args, timeout=max(5, int(wall_limit_s) + 3))
                    rmeta = self._parse_meta(rmeta_path)
                finally:
                    rmeta_path.unlink(missing_ok=True)

                elapsed_ms = round(float(rmeta.get("time", "0")) * 1000)
                peak_kib = int(rmeta["cg-mem"]) if "cg-mem" in rmeta else None
                status = rmeta.get("status")
                raw_out = out_file.read_bytes()[:OUTPUT_LIMIT + 1] if out_file.is_file() else b""
                raw_err = err_file.read_bytes()[:OUTPUT_LIMIT + 1] if err_file.is_file() else b""

                if status == "TO":
                    reason, exit_code, observed = "TIMEOUT", None, None
                elif rmeta.get("cg-oom-killed") == "1":
                    reason, exit_code, observed = "OOM", None, None
                elif len(raw_out) > OUTPUT_LIMIT or len(raw_err) > OUTPUT_LIMIT or rmeta.get("exitsig") == "25":
                    reason, exit_code, observed = "OUTPUT_LIMIT", None, None
                elif status == "SG":
                    reason, exit_code, observed = "EXITED", 128 + int(rmeta.get("exitsig", "1")), None
                else:
                    exit_code = int(rmeta.get("exitcode", "0"))
                    reason = "EXITED"
                    observed = None
                    if exit_code == 0:
                        try:
                            observed = raw_out.decode("utf-8")
                        except UnicodeDecodeError:
                            reason, exit_code = "INVALID_OUTPUT", None
                results.append({
                    "index": index,
                    "terminationReason": reason,
                    "exitCode": exit_code,
                    "output": observed,
                    "timeMs": elapsed_ms,
                    "memoryKiB": peak_kib,
                })

            cases_ms = round((time.monotonic() - cases_start) * 1000)
            logging.info(
                "sandbox_timing backend=isolate submitId=%s generation=%d language=%s cases=%d "
                "compileMs=%d caseWallMs=%d caseProgramMs=%d totalMs=%d",
                payload["submitId"], payload["generation"], language, len(results), compile_ms, cases_ms,
                sum(item["timeMs"] for item in results), round((time.monotonic() - started) * 1000),
            )
            return {"outcome": "COMPLETED", "cases": results}
        finally:
            self._run_isolate(["--cg", f"--box-id={box_id}", "--cleanup"], timeout=5)
            self._boxes.put(box_id)
