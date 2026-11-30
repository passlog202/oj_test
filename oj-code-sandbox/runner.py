"""Docker sandbox for a dedicated Linux execution node."""
import hashlib
import hmac
import io
import json
import logging
import os
import re
import selectors
import ssl
import subprocess
import tarfile
import tempfile
import threading
import time
import uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path, PurePosixPath

from languages import TOOLCHAINS
from metering import MemoryMeter, MeterError


KIB = 1024
OUTPUT_LIMIT = 64 * KIB
REQUEST_LIMIT = 8 * 1024 * KIB
ARCHIVE_LIMIT = 4 * 1024 * KIB
LABEL = "oj.sandbox.worker"
IMAGE = re.compile(r"[A-Za-z0-9._:/-]+@(sha256:[0-9a-f]{64})")


def image_registry(config):
    if not isinstance(config, dict) or not config:
        raise ValueError("Configure at least one sandbox image")
    result = {}
    for language, images in config.items():
        if language not in TOOLCHAINS or not isinstance(images, list) or not images:
            raise ValueError("Invalid sandbox language configuration")
        for image in images:
            match = IMAGE.fullmatch(image) if isinstance(image, str) else None
            if match is None or (language, match[1]) in result:
                raise ValueError("Sandbox images must use unique, fixed digests per language")
            result[language, match[1]] = image
    return result


class RunnerFailure(Exception):
    pass


class ExecutionDeadline(Exception):
    pass


def validate(payload, images):
    fields = {"submitId", "generation", "code", "language", "imageDigest", "inputs",
              "timeLimitMs", "memoryLimitKiB", "executionBudgetMs"}
    if type(payload) is not dict or payload.keys() != fields:
        raise ValueError()
    number_ranges = {"generation": (1, 3), "timeLimitMs": (1, 3000),
                     "memoryLimitKiB": (65536, 262144), "executionBudgetMs": (1, 60000)}
    for key, (low, high) in number_ranges.items():
        if type(payload[key]) is not int or not low <= payload[key] <= high:
            raise ValueError()
    submit_id = payload["submitId"]
    if (type(submit_id) is not str or not re.fullmatch("[1-9][0-9]{0,18}", submit_id)
            or int(submit_id) > 9223372036854775807):
        raise ValueError()
    language, digest = payload["language"], payload["imageDigest"]
    if not isinstance(language, str) or not isinstance(digest, str) or (language, digest) not in images:
        raise ValueError()
    code, inputs = payload["code"], payload["inputs"]
    if type(code) is not str or not code.strip() or len(code.encode("utf-8")) > OUTPUT_LIMIT:
        raise ValueError()
    if type(inputs) is not list or not 1 <= len(inputs) <= 16:
        raise ValueError()
    if any(type(value) is not str or len(value.encode("utf-8")) > OUTPUT_LIMIT for value in inputs):
        raise ValueError()
    if 11000 + len(inputs) * (payload["timeLimitMs"] + 500) > payload["executionBudgetMs"]:
        raise ValueError()


class DockerRunner:
    def __init__(self, images, socket, worker, work, launcher):
        self.images = images
        self.launcher = launcher
        self.meter_prefix = "ojsandbox" + hashlib.sha256(worker.encode("ascii")).hexdigest()[:16]
        self.prefix = ("docker", "--host", f"unix://{socket}")
        self.worker = worker
        self.work = work
        self.cleanup_failed = threading.Event()

    def docker(self, *args, timeout=5, check=True):
        try:
            result = subprocess.run(self.prefix + args, stdin=subprocess.DEVNULL, capture_output=True,
                                    timeout=timeout, check=False)
        except (OSError, subprocess.TimeoutExpired) as error:
            raise RunnerFailure() from error
        if check and result.returncode != 0:
            raise RunnerFailure()
        return result

    def sweep(self):
        info = self.docker("info", "--format",
                           "{{.OSType}} {{.MemoryLimit}} {{.SwapLimit}} {{.PidsLimit}} "
                           "{{.CgroupDriver}} {{.CgroupVersion}}")
        if info.stdout.strip() != b"linux true true true systemd 2":
            raise RunnerFailure("Require local Docker with systemd cgroup v2 and resource limits")
        for image in set(self.images.values()):
            self.docker("image", "inspect", "--format", "{{.Id}}", image)
        ids = self.docker("ps", "-aq", "--filter", f"label={LABEL}={self.worker}").stdout.split()
        for identity in ids:
            self.docker("rm", "-f", "-v", identity.decode("ascii"))
        probe = MemoryMeter(self.meter_prefix, uuid.uuid4().hex)
        for group in probe.path.parent.glob(f"{self.meter_prefix}-*.slice"):
            identity = group.name.removeprefix(self.meter_prefix + "-").removesuffix(".slice")
            if re.fullmatch("[0-9a-f]{32}", identity):
                MemoryMeter(self.meter_prefix, identity).close()
        try:
            probe.start()
        finally:
            probe.close()
        self.cleanup_failed.clear()

    def verify_measurement(self):
        # A readable host counter alone does not prove Docker charges this slice.
        with tempfile.TemporaryDirectory(dir=self.work, prefix="probe-") as temporary:
            source = Path(temporary) / "source"
            source.mkdir(mode=0o755)
            (source / "input").touch(mode=0o444)
            for image in sorted(set(self.images.values())):
                _, _, reason, code, peak = self.container(
                    image, source, source, 64 * KIB, ("/bin/true",),
                    time.monotonic() + 8, 2, OUTPUT_LIMIT)
                if reason != "EXITED" or code != 0 or peak is None:
                    raise RunnerFailure(f"Runtime measurement probe failed for {image}")

    def execute(self, payload):
        overall = time.monotonic() + payload["executionBudgetMs"] / 1000
        language = payload["language"]
        tool = TOOLCHAINS[language]
        image = self.images[language, payload["imageDigest"]]
        with tempfile.TemporaryDirectory(dir=self.work, prefix="job-") as temporary:
            work = Path(temporary)
            source = work / "source"
            source.mkdir(mode=0o755)
            artifacts = work / "artifacts"
            artifacts.mkdir(mode=0o755)
            source_file = source / tool.source
            source_file.write_bytes(payload["code"].encode("utf-8"))
            source_file.chmod(0o444)
            output, _, reason, exit_code, _ = self.container(
                image, source, None, 256 * KIB, ("/bin/sh", "-c", tool.prepare),
                overall, 10, ARCHIVE_LIMIT, go_build=language == "go")
            if reason in ("OOM", "OUTPUT_LIMIT", "TIMEOUT"):
                return {"outcome": "COMPILE_REJECTED", "reason": "RESOURCE_LIMIT"}
            if exit_code == 42:
                return {"outcome": "COMPILE_REJECTED", "reason": "SOURCE_ERROR"}
            if exit_code != 0:
                raise RunnerFailure()
            if tool.artifact is not None:
                extract_artifacts(output, artifacts, tool.artifact)
            results = []
            command = tool.command
            if language == "java":
                heap = payload["memoryLimitKiB"] * 70 // (100 * KIB)
                command = (command[0], f"-Xmx{heap}m", *command[1:])
            for index, value in enumerate(payload["inputs"]):
                path = source / "input"
                path.unlink(missing_ok=True)
                path.write_bytes(value.encode("utf-8"))
                path.chmod(0o444)
                output, elapsed, reason, exit_code, peak = self.container(
                    image, source, artifacts, payload["memoryLimitKiB"], command,
                    overall, payload["timeLimitMs"] / 1000, OUTPUT_LIMIT)
                observed = None
                if reason == "EXITED" and exit_code == 0:
                    try:
                        observed = output.decode("utf-8")
                    except UnicodeDecodeError:
                        reason, exit_code = "INVALID_OUTPUT", None
                results.append({"index": index, "terminationReason": reason,
                                "exitCode": exit_code, "output": observed,
                                "timeMs": elapsed, "memoryKiB": peak})
        missing = sum(item["memoryKiB"] is None for item in results)
        logging.log(logging.WARNING if missing else logging.INFO,
                    "memory_measurement worker=%s language=%s cases=%d missing=%d",
                    self.worker, language, len(results), missing)
        return {"outcome": "COMPLETED", "cases": results}

    def container(self, image, source, artifacts, memory_kib, entry, overall, duration, limit, go_build=False):
        identity = uuid.uuid4().hex
        name = f"oj-{self.worker}-{identity}"
        meter = MemoryMeter(self.meter_prefix, identity) if artifacts is not None else None
        memory = str(memory_kib * KIB)
        work_size, tmp_size = ("8m", "32m") if go_build else ("8m", "8m")
        command = ["create", "--name", name, "--label", f"{LABEL}={self.worker}", "--pull", "never",
                   "--network", "none", "--read-only", "--ipc", "none",
                   "--user", "65532:65532", "--cap-drop", "ALL", "--security-opt", "no-new-privileges",
                   "--pids-limit", "64", "--cpus", "1", "--memory", memory, "--memory-swap", memory,
                   "--log-driver", "none", "--tmpfs", f"/work:rw,noexec,nosuid,nodev,size={work_size},mode=1777",
                   "--tmpfs", f"/tmp:rw,noexec,nosuid,nodev,size={tmp_size},mode=1777",
                   "--mount", f"type=bind,source={source},target=/source,readonly"]
        if meter is None:
            command.extend(("--init", "--entrypoint", entry[0], image, *entry[1:]))
        else:
            command.extend(("--cgroup-parent", meter.slice,
                            "--mount", f"type=bind,source={artifacts},target=/artifacts,readonly",
                            "--mount", f"type=bind,source={self.launcher},target=/oj-launcher,readonly",
                            "--entrypoint", "/oj-launcher", image, *entry))
        removed = False
        try:
            if meter is not None:
                meter.start()
            self.docker(*command, timeout=remaining(overall, 5))
            output, timing, forced = self.capture(name, overall, duration, limit, meter is not None)
            if forced is not None:
                self.remove(name)
                removed = True
                reason, exit_code = forced, None
            else:
                state = json.loads(self.docker("inspect", "--format", "{{json .State}}", name,
                                               timeout=remaining(overall, 3)).stdout)
                if state.get("Status") != "exited" or state.get("Error"):
                    raise RunnerFailure()
                exit_code = state["ExitCode"]
                reason = "EXITED"
                if state.get("OOMKilled") or (meter is not None and meter.oom_killed()):
                    reason, exit_code = "OOM", None
                if meter is not None and timing.finished is None and reason != "OOM":
                    raise RunnerFailure("Missing trusted process exit")
            peak = meter.peak() if meter is not None else None
        finally:
            try:
                try:
                    if not removed:
                        self.remove(name)
                finally:
                    if meter is not None:
                        meter.close()
            except (RunnerFailure, MeterError):
                self.cleanup_failed.set()
                raise
        remaining(overall, 5)
        return output, timing.elapsed(), reason, exit_code, peak

    def remove(self, name):
        outcome = self.docker("rm", "-f", "-v", name, check=False)
        if outcome.returncode != 0 and b"No such container" not in outcome.stderr:
            raise RunnerFailure()

    def capture(self, name, overall, duration, limit, measured):
        try:
            proc = subprocess.Popen(self.prefix + ("start", "-a", name), stdin=subprocess.DEVNULL,
                                    stdout=subprocess.PIPE, stderr=subprocess.PIPE)
        except OSError as error:
            raise RunnerFailure() from error
        output, control = bytearray(), bytearray()
        stderr_bytes = 0
        timing = Timing(duration, measured)
        try:
            with proc.stdout, proc.stderr, selectors.DefaultSelector() as ready:
                ready.register(proc.stdout, selectors.EVENT_READ)
                ready.register(proc.stderr, selectors.EVENT_READ)
                while ready.get_map():
                    now = time.monotonic_ns()
                    if now >= round(overall * 1e9):
                        raise ExecutionDeadline()
                    deadline = timing.deadline()
                    until = overall if deadline is None else min(overall, deadline / 1e9)
                    events = ready.select(max(0, until - now / 1e9))
                    # Observe a queued lifecycle signal before deciding an output or time limit.
                    events.sort(key=lambda item: item[0].fileobj is not proc.stderr)
                    for key, _ in events:
                        chunk = os.read(key.fileobj.fileno(), 8192)
                        if not chunk:
                            ready.unregister(key.fileobj)
                        elif key.fileobj is proc.stdout:
                            output.extend(chunk)
                        elif measured:
                            control.extend(chunk)
                            while b"\n" in control:
                                line, _, control = control.partition(b"\n")
                                timing.event(line)
                            if len(control) > 64:
                                raise RunnerFailure("Invalid launcher event")
                        else:
                            stderr_bytes += len(chunk)
                    if timing.timed_out(time.monotonic_ns()):
                        return b"", timing, "TIMEOUT"
                    if len(output) > limit or stderr_bytes > OUTPUT_LIMIT or timing.output_limited:
                        if timing.started is None:
                            raise RunnerFailure()
                        timing.observe_finish()
                        return b"", timing, "OUTPUT_LIMIT"
                if timing.started is None or control:
                    raise RunnerFailure("Missing trusted process start")
                timing.observe_finish()
                proc.wait(timeout=remaining(overall, 1))
                return bytes(output), timing, None
        except subprocess.TimeoutExpired as error:
            raise RunnerFailure() from error
        finally:
            if proc.poll() is None:
                proc.kill()
                proc.wait(timeout=2)


class Timing:
    def __init__(self, duration, measured):
        self.duration = round(duration * 1e9)
        self.started = None if measured else time.monotonic_ns()
        self.finished = None
        self.output_limited = False
        self.observed = None

    def event(self, line):
        match = re.fullmatch(rb"(START|EXIT|STDERR_LIMIT) ([0-9]{1,20})", line)
        if match is None:
            raise RunnerFailure("Invalid launcher event")
        kind, timestamp = match[1], int(match[2])
        if timestamp > time.monotonic_ns():
            raise RunnerFailure("Invalid launcher clock")
        if kind == b"START" and self.started is None:
            self.started = timestamp
        elif self.started is None or timestamp < self.started:
            raise RunnerFailure("Invalid launcher event order")
        elif kind == b"EXIT" and self.finished is None:
            self.finished = timestamp
        elif kind == b"STDERR_LIMIT" and not self.output_limited:
            self.output_limited = True
            self.finished = min(self.finished or timestamp, timestamp)
        else:
            raise RunnerFailure("Duplicate launcher event")

    def deadline(self):
        return self.started + self.duration if self.started is not None and self.finished is None else None

    def timed_out(self, now):
        if self.started is None:
            return False
        deadline = self.started + self.duration
        if (self.finished if self.finished is not None else now) < deadline:
            return False
        self.finished = deadline
        return True

    def observe_finish(self):
        self.observed = time.monotonic_ns()

    def elapsed(self):
        return max(0, round(((self.finished or self.observed) - self.started) / 1_000_000))


def extract_artifacts(data, directory, artifact):
    try:
        with tarfile.open(fileobj=io.BytesIO(data), mode="r:") as archive:
            extracted = 0
            for entry in archive:
                name = PurePosixPath(entry.name)
                if name.is_absolute() or ".." in name.parts:
                    raise RunnerFailure()
                if entry.isdir() and artifact == ".class":
                    continue
                allowed = name.suffix == artifact if artifact == ".class" else name.parts == (artifact,)
                if not entry.isreg() or not allowed or entry.size > ARCHIVE_LIMIT:
                    raise RunnerFailure()
                target = directory.joinpath(*name.parts)
                target.parent.mkdir(parents=True, exist_ok=True, mode=0o755)
                with target.open("xb") as output:
                    output.write(archive.extractfile(entry).read(ARCHIVE_LIMIT + 1))
                target.chmod(0o444 if artifact == ".class" else 0o555)
                extracted += 1
            if extracted == 0 and artifact != ".class":
                raise RunnerFailure()
    except (OSError, tarfile.TarError) as error:
        raise RunnerFailure() from error


def remaining(deadline, maximum):
    left = deadline - time.monotonic()
    if left <= 0:
        raise ExecutionDeadline()
    return min(maximum, left)


def maintain(runner, slots, capacity, stop):
    while not stop.wait(30):
        reserved = 0
        try:
            while reserved < capacity and slots.acquire(blocking=False):
                reserved += 1
            if reserved == capacity:
                runner.sweep()
        except (RunnerFailure, MeterError):
            runner.cleanup_failed.set()
        finally:
            for _ in range(reserved):
                slots.release()


class SandboxHandler(BaseHTTPRequestHandler):
    def setup(self):
        super().setup()
        self.connection.settimeout(8)

    def do_POST(self):
        if self.path != "/inner/sandbox/execute":
            return self.respond(404, "Not Found")
        if not hmac.compare_digest(self.server.token, self.headers.get("X-Internal-Token", "").encode("utf-8")):
            return self.respond(401, "Unauthorized")
        try:
            raw_length = self.headers.get("Content-Length", "")
            if (not self.headers.get_content_type() == "application/json"
                    or self.headers.get("Content-Encoding", "identity") != "identity"
                    or self.headers.get("Transfer-Encoding") or not re.fullmatch("[0-9]{1,12}", raw_length)):
                return self.respond(400, "Bad Request")
            length = int(raw_length)
            if length > REQUEST_LIMIT:
                return self.respond(413, "Request Entity Too Large")
            payload = json.loads(self.rfile.read(length))
            validate(payload, self.server.runner.images)
        except (ValueError, UnicodeError, TimeoutError, RecursionError):
            return self.respond(400, "Bad Request")
        if self.server.runner.cleanup_failed.is_set():
            return self.respond(503, "Service Unavailable")
        if not self.server.slots.acquire(blocking=False):
            return self.respond(429, "Too Many Requests", {"reasonCode": "SANDBOX_CAPACITY"})
        try:
            result = self.server.runner.execute(payload)
        except ExecutionDeadline:
            result = {"outcome": "EXECUTION_FAILED", "reason": "EXECUTION_DEADLINE"}
        except (RunnerFailure, MeterError, OSError, ValueError):
            result = {"outcome": "EXECUTION_FAILED", "reason": "RUNNER_FAILURE"}
        finally:
            self.server.slots.release()
        result.update(submitId=payload["submitId"], generation=payload["generation"])
        return self.respond(200, "ok", result)

    def respond(self, status, message, data=None):
        body = json.dumps({"code": 0 if status == 200 else status * 100, "message": message,
                           "data": data}, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        if status == 429:
            self.send_header("Retry-After", "1")
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, format, *args):
        return


def main():
    import fcntl
    logging.basicConfig(level=logging.INFO)
    if "OJ_SANDBOX_IMAGES" in os.environ:
        images = image_registry(json.loads(Path(os.environ["OJ_SANDBOX_IMAGES"]).read_text()))
    else:
        images = image_registry({"java": [os.environ["OJ_SANDBOX_IMAGE"]]})
    launcher = Path(os.environ.get("OJ_SANDBOX_LAUNCHER", "/usr/local/libexec/oj-sandbox-launcher")).resolve()
    if "," in str(launcher) or not launcher.is_file() or not os.access(launcher, os.X_OK):
        raise ValueError("Install the trusted sandbox launcher before starting the service")
    worker = os.environ.get("OJ_SANDBOX_WORKER_ID", "local")
    token = os.environ["OJ_SANDBOX_TOKEN"].encode("utf-8")
    host = os.environ.get("OJ_SANDBOX_BIND", "127.0.0.1")
    default_slots = str(min(4, max(2, os.cpu_count() or 2)))
    slots = int(os.environ.get("OJ_SANDBOX_SLOTS", default_slots))
    if (len(token) < 32
            or not re.fullmatch("[a-z0-9-]{1,24}", worker) or not 1 <= slots <= 16):
        raise ValueError("Invalid sandbox configuration")
    work = Path(os.environ.get("OJ_SANDBOX_WORK", "/var/lib/oj-sandbox")).resolve()
    work.mkdir(mode=0o700, parents=True, exist_ok=True)
    if "," in str(work) or work.stat().st_uid != os.getuid() or work.stat().st_mode & 0o077:
        raise ValueError("Sandbox work directory must be owned by the service and private")
    with (work / "worker.lock").open("a", encoding="utf-8") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        runner = DockerRunner(images, os.environ.get("OJ_DOCKER_SOCKET", "/var/run/docker.sock"), worker, work, launcher)
        runner.sweep()
        runner.verify_measurement()
        with ThreadingHTTPServer((host, int(os.environ.get("OJ_SANDBOX_PORT", "8190"))), SandboxHandler) as server:
            server.runner, server.token = runner, token
            server.slots = threading.BoundedSemaphore(slots)
            certificate = os.environ.get("OJ_SANDBOX_TLS_CERT")
            if certificate or host != "127.0.0.1":
                tls = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
                tls.minimum_version = ssl.TLSVersion.TLSv1_2
                tls.load_cert_chain(certificate, os.environ["OJ_SANDBOX_TLS_KEY"])
                server.socket = tls.wrap_socket(server.socket, server_side=True)
            stop = threading.Event()
            maintenance = threading.Thread(target=maintain, args=(runner, server.slots, slots, stop), daemon=True)
            maintenance.start()
            try:
                server.serve_forever()
            finally:
                stop.set()


if __name__ == "__main__":
    main()
