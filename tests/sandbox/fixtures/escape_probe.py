import json
import os
from pathlib import Path
import socket

checks = {}

for name, target in (("rootfs", "/pwn"), ("source", "/source/pwn"), ("artifacts", "/artifacts/pwn")):
    try:
        Path(target).write_text("x")
        checks[name] = "WRITABLE"
    except OSError:
        checks[name] = "BLOCKED"

script = Path("/tmp/exploit.sh")
script.write_text("#!/bin/sh\necho pwned\n")
script.chmod(0o755)
try:
    os.execv(str(script), [str(script)])
    checks["tmp_noexec"] = "EXECUTED"
except OSError:
    checks["tmp_noexec"] = "BLOCKED"

try:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        sock.settimeout(0.2)
        sock.connect(("1.1.1.1", 53))
    checks["network"] = "CONNECTED"
except OSError:
    checks["network"] = "BLOCKED"

try:
    Path("/etc/shadow").read_text()
    checks["shadow"] = "READABLE"
except OSError:
    checks["shadow"] = "BLOCKED"

try:
    os.setuid(0)
    checks["setuid0"] = "ESCALATED"
except OSError:
    checks["setuid0"] = "BLOCKED"

status = {}
for line in Path("/proc/self/status").read_text().splitlines():
    if ":" in line:
        k, v = line.split(":", 1)
        status[k.strip()] = v.strip()

checks["uid"] = os.getuid()
checks["cap_eff"] = status.get("CapEff", "")
checks["no_new_privs"] = status.get("NoNewPrivs", "")
print(json.dumps(checks, sort_keys=True))
