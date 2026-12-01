"""Verify request and artifact handling without a Docker daemon."""
import http.client
import io
import json
import tarfile
import tempfile
import threading
import time
import unittest
from http.server import ThreadingHTTPServer
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

from runner import DockerRunner, ExecutionDeadline, RunnerFailure, SandboxHandler, extract_artifacts, image_registry, validate


class SandboxBoundaryTest(unittest.TestCase):
    def setUp(self):
        self.digest = "sha256:" + "1" * 64
        self.images = image_registry({"java": ["repo/java@" + self.digest],
                                      "python": ["repo/python@sha256:" + "2" * 64]})
        self.valid = {
            "submitId": "9223372036854775807", "generation": 1, "code": "class Main {}",
            "language": "java", "imageDigest": self.digest, "inputs": ["", "一"],
            "timeLimitMs": 500, "memoryLimitKiB": 65536, "executionBudgetMs": 60000,
        }

    def test_request_bounds_are_applied_before_execution(self):
        validate(self.valid, self.images)
        for delta in ({"generation": True}, {"inputs": ["好" * 22000]},
                      {"memoryLimitKiB": 65535}, {"executionBudgetMs": 11000},
                      {"language": "python"}, {"language": []}, {"expectedOutputs": ["secret"]}, {"submitId": "9223372036854775808"}):
            with self.subTest(delta=list(delta)), self.assertRaises(ValueError):
                validate(self.valid | delta, self.images)

    def test_acceptance_header_precedes_execution_result(self):
        release = threading.Event()

        def execute(_):
            if not release.wait(5):
                raise AssertionError("Execution must wait until the client receives the header")
            return {"outcome": "COMPILE_REJECTED", "reason": "SOURCE_ERROR"}

        with ThreadingHTTPServer(("127.0.0.1", 0), SandboxHandler) as server:
            server.runner = SimpleNamespace(images=self.images, cleanup_failed=threading.Event(), execute=execute)
            server.slots = threading.BoundedSemaphore(1)
            server.token = b"test-token"
            thread = threading.Thread(target=server.serve_forever)
            thread.start()
            connection = http.client.HTTPConnection("127.0.0.1", server.server_port, timeout=4)
            try:
                headers = {"Content-Type": "application/json", "X-Internal-Token": "test-token",
                           "X-OJ-Sandbox-Progress": "1"}
                connection.request("POST", "/inner/sandbox/execute", json.dumps(self.valid), headers)
                response = connection.getresponse()
                self.assertEqual(response.status, 200)
                self.assertEqual(response.getheader("X-OJ-Sandbox-Status"), "SANDBOX_ACCEPTED")
                release.set()
                self.assertEqual(json.load(response)["data"]["submitId"], self.valid["submitId"])
            finally:
                release.set()
                connection.close()
                server.shutdown()
                thread.join()

    def test_compiled_archive_is_limited_to_regular_class_files(self):
        with tempfile.TemporaryDirectory() as work:
            directory = Path(work)
            extract_artifacts(self.archive("./pkg/Main.class"), directory, ".class")
            self.assertEqual((directory / "pkg/Main.class").read_bytes(), b"fixture")
            for name, kind in (("../outside.class", tarfile.REGTYPE), ("escape.class", tarfile.SYMTYPE),
                               ("script.sh", tarfile.REGTYPE)):
                with self.subTest(name=name), self.assertRaises(RunnerFailure):
                    extract_artifacts(self.archive(name, kind), directory, ".class")

    def test_native_artifact_is_executable_and_requires_the_fixed_name(self):
        with tempfile.TemporaryDirectory() as work:
            directory = Path(work)
            extract_artifacts(self.archive("program"), directory, "program")
            self.assertEqual((directory / "program").stat().st_mode & 0o777, 0o555)
            with self.assertRaises(RunnerFailure):
                extract_artifacts(self.archive("other"), directory, "program")

    def test_cgroup_cleanup_is_attempted_when_container_removal_fails(self):
        directory = Path("/unused")
        runner = DockerRunner({}, "/unused/docker.sock", "fixture", directory, directory / "launcher")
        with (patch("runner.MemoryMeter") as meter,
              patch.object(runner, "create_container"),
              patch.object(runner, "capture", side_effect=ExecutionDeadline),
              patch.object(runner, "remove", side_effect=RunnerFailure)):
            with self.assertRaises(RunnerFailure):
                runner.container("fixture", directory, directory, 65536, ("/bin/true",),
                                 time.monotonic() + 5, 1, 1024)
            meter.return_value.close.assert_called_once_with()
            self.assertTrue(runner.cleanup_failed.is_set())

    @staticmethod
    def archive(name, kind=tarfile.REGTYPE):
        data = io.BytesIO()
        with tarfile.open(fileobj=data, mode="w") as output:
            entry = tarfile.TarInfo(name)
            entry.type = kind
            entry.size = 7 if entry.isreg() else 0
            output.addfile(entry, io.BytesIO(b"fixture") if entry.isreg() else None)
        return data.getvalue()


if __name__ == "__main__":
    unittest.main()
