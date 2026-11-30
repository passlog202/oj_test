"""Keep a systemd cgroup alive after Docker removes the container cgroup."""
import subprocess
import time
from pathlib import Path


CGROUP = Path("/sys/fs/cgroup")
SYSTEMD = ("busctl", "call", "org.freedesktop.systemd1", "/org/freedesktop/systemd1",
           "org.freedesktop.systemd1.Manager")


class MeterError(Exception):
    pass


class MemoryMeter:
    def __init__(self, prefix, identity):
        self.slice = f"{prefix}-{identity}.slice"
        self.path = CGROUP / f"{prefix}.slice" / self.slice

    def start(self):
        self.command(*SYSTEMD, "StartTransientUnit", "ssa(sv)a(sa(sv))",
                     self.slice, "fail", "1", "MemoryAccounting", "b", "true", "0")
        deadline = time.monotonic() + 0.5
        while not (self.path / "memory.peak").is_file():
            if time.monotonic() >= deadline:
                raise MeterError("cgroup v2 memory.peak unavailable")
            time.sleep(0.005)

    def peak(self):
        try:
            peak = int((self.path / "memory.peak").read_text(encoding="ascii"))
            if peak <= 0:
                raise ValueError("empty memory counter")
            return (peak + 1023) // 1024
        except (OSError, ValueError):
            return None

    def oom_killed(self):
        try:
            counts = dict(line.split() for line in (self.path / "memory.events").read_text().splitlines())
            return int(counts["oom_kill"]) > 0
        except (OSError, KeyError, ValueError):
            return False

    def close(self):
        self.command("systemctl", "stop", self.slice)

    @staticmethod
    def command(*args):
        try:
            subprocess.run(args, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
                           stderr=subprocess.DEVNULL, check=True, timeout=2)
        except (OSError, subprocess.SubprocessError) as error:
            raise MeterError("systemd cgroup operation failed") from error
