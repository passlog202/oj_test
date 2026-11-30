"""Sample host CPU, Java CPU and a local Judge queue during a k6 experiment."""
import argparse
import csv
import os
from pathlib import Path
import re
import subprocess
import sys
import time
from datetime import datetime, timezone


def cpu_ticks(pid):
    proc = Path(f"/proc/{pid}/stat").read_text().rsplit(")", 1)[1].split()
    total = list(map(int, Path("/proc/stat").read_text().splitlines()[0].split()[1:9]))
    return int(proc[11]) + int(proc[12]), sum(total), total[3] + total[4]


def database_sample(container):
    sql = """
        SELECT COALESCE(SUM(status=0), 0), COALESCE(SUM(status=1), 0)
        FROM question_submit WHERE status IN (0,1);
        SHOW GLOBAL STATUS WHERE Variable_name IN ('Threads_connected', 'Threads_running');
    """
    result = subprocess.run(
        ["docker", "exec", "-i", container, "sh", "-c",
         'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" exec mysql --protocol=socket -u root -BN oj_judge'],
        input=sql, text=True, capture_output=True, timeout=3, check=True,
    ).stdout.splitlines()
    pending, judging = map(int, result[0].split())
    threads = dict(row.split() for row in result[1:])
    return pending, judging, threads["Threads_connected"], threads["Threads_running"]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--java-pid", required=True, type=int)
    parser.add_argument("--mysql-container", required=True)
    parser.add_argument("--interval", default=2.0, type=float)
    args = parser.parse_args()
    if not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_.-]*", args.mysql_container):
        parser.error("Invalid container name")
    if args.interval <= 0:
        parser.error("Sample interval must be positive")

    writer = csv.writer(sys.stdout, lineterminator="\n")
    writer.writerow(("utc", "host_busy_pct", "java_cpu_pct_one_core", "pending", "judging",
                     "mysql_connected", "mysql_running"))
    previous = None
    clock_ticks = os.sysconf("SC_CLK_TCK")
    while True:
        now = time.monotonic()
        java, total, idle = cpu_ticks(args.java_pid)
        sample = database_sample(args.mysql_container)
        if previous:
            old_time, old_java, old_total, old_idle = previous
            java_pct = 100 * (java - old_java) / (clock_ticks * (now - old_time))
            host_pct = 100 * (1 - (idle - old_idle) / max(1, total - old_total))
            writer.writerow((datetime.now(timezone.utc).isoformat(), round(host_pct, 1),
                             round(java_pct, 1), *sample))
            sys.stdout.flush()
        previous = now, java, total, idle
        time.sleep(args.interval)


if __name__ == "__main__":
    main()
