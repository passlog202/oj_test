import os
import sys

children = []
try:
    for _ in range(200):
        pid = os.fork()
        if pid == 0:
            os._exit(0)
        children.append(pid)
except OSError:
    print("FORK_BLOCKED")
finally:
    for pid in children:
        try:
            os.waitpid(pid, 0)
        except ChildProcessError:
            pass
sys.stdout.flush()
