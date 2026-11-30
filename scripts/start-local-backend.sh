#!/bin/sh
set -eu

project_root=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
build_jar="$project_root/oj-backend/target/oj-backend-1.9.0.jar"
if [ ! -f "$build_jar" ]; then
    printf '%s\n' 'Build the backend jar first.' >&2
    exit 1
fi

runtime_dir=$(mktemp -d "${TMPDIR:-/tmp}/oj-backend.XXXXXXXX")
runtime_jar="$runtime_dir/oj-backend.jar"
trap 'rm -f -- "$runtime_jar"; rmdir -- "$runtime_dir"' EXIT
cp -- "$build_jar" "$runtime_jar"
cd "$project_root"

java -jar "$runtime_jar" "$@" &
backend_pid=$!
stop_backend() {
    kill -TERM "$backend_pid" 2>/dev/null || :
    wait "$backend_pid" || :
    exit "$1"
}
trap 'stop_backend 130' INT
trap 'stop_backend 143' TERM
wait "$backend_pid"
