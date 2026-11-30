import sys

chunk = b"A" * 8192
for _ in range(32):
    sys.stdout.buffer.write(chunk)
    sys.stdout.buffer.flush()
