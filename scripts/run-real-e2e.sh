#!/usr/bin/env bash
# Start an isolated integration environment, run HTTP and browser tests, then stop it.
set -euo pipefail
cd -- "$(dirname -- "$0")/.."
root=$PWD
reports=$root/reports/integration
mkdir -p "$reports"
scratch=$(mktemp -d "${RUNNER_TEMP:-${TMPDIR:-/tmp}}/oj-integration.XXXXXXXX")
chmod 755 "$scratch"
project="oj-integration-${scratch##*.}"
project=${project,,}
export OJ_MYSQL_PORT=${OJ_E2E_MYSQL_PORT:-13377}
export OJ_PORT=${OJ_E2E_API_PORT:-18177}
export OJ_SANDBOX_PORT=${OJ_E2E_SANDBOX_PORT:-18190}
export OJ_E2E_WEB_PORT=${OJ_E2E_WEB_PORT:-4174}
export OJ_GATEWAY_URL="http://127.0.0.1:$OJ_PORT"
export OJ_QA_URL="$OJ_GATEWAY_URL"
export OJ_QA_DB_HOST=127.0.0.1 OJ_QA_DB_PORT="$OJ_MYSQL_PORT"
export OJ_QA_ADMIN_ACCOUNT=oj-ci-admin OJ_QA_DB_USER=oj_ci_quality OJ_QA_REAL_SANDBOX=1
python=${OJ_E2E_PYTHON:-python3}
image=${OJ_E2E_PYTHON_IMAGE:-python@sha256:1cbf5090b131eace73aff87e4e5d3d27900ee5ffbe8d61fa2ede4bd6e231c7cf}
compose=(docker compose --project-name "$project" --env-file "$scratch/database.env" -f deploy/compose.database.yml)
if [[ ${OJ_E2E_BIND_MYSQL:-0} == 1 ]]; then
    mkdir "$scratch/mysql"
    printf 'services:\n  mysql:\n    volumes:\n      - "%s/mysql:/var/lib/mysql"\n' "$scratch" > "$scratch/bind.yml"
    compose+=(-f "$scratch/bind.yml")
fi

secret() {
    local name=$1 value
    value=$(openssl rand -hex 24)
    if [[ ${GITHUB_ACTIONS:-} == true ]]; then
        printf '::add-mask::%s\n' "$value" >&2
    fi
    export "$name=$value"
}

cleanup() {
    local status=$?
    trap - EXIT
    if [[ -n ${backend_pid:-} ]]; then
        kill -TERM "$backend_pid" 2>/dev/null || true
        wait "$backend_pid" 2>/dev/null || true
    fi
    if [[ -z ${runner_pid:-} && -f "$scratch/runner.pid" ]]; then
        runner_pid=$(cat "$scratch/runner.pid")
    fi
    if [[ -n ${runner_pid:-} ]]; then
        sudo -n kill -TERM "$runner_pid" 2>/dev/null || true
        wait "${runner_job:-}" 2>/dev/null || true
    fi
    if [[ -f "$scratch/database.env" ]]; then
        mkdir -p "$reports"
        "${compose[@]}" down --volumes > "$reports/compose-down.log" 2>&1 || {
            if (( status == 0 )); then status=1; fi
            cat "$reports/compose-down.log" >&2
        }
    fi
    # Only remove the dedicated temporary directory created above.
    sudo -n python3 - "$scratch" <<'PY' || true
from pathlib import Path
import shutil
import sys

path = Path(sys.argv[1])
if path.is_absolute() and path.name.startswith("oj-integration."):
    shutil.rmtree(path)
PY
    exit "$status"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

umask 077
for name in MYSQL_ROOT_PASSWORD OJ_USER_MIGRATION_PASSWORD OJ_USER_APP_PASSWORD \
    OJ_QUESTION_MIGRATION_PASSWORD OJ_QUESTION_APP_PASSWORD OJ_JUDGE_MIGRATION_PASSWORD OJ_JUDGE_APP_PASSWORD; do
    secret "$name"
    printf '%s=%s\n' "$name" "${!name}" >> "$scratch/database.env"
done
secret OJ_QA_ADMIN_PASSWORD
secret OJ_QA_DB_PASSWORD
secret OJ_SANDBOX_TOKEN
printf 'export OJ_SANDBOX_TOKEN=%s\n' "$OJ_SANDBOX_TOKEN" > "$scratch/runner.env"
umask 022

"${compose[@]}" up -d --wait mysql
for service in user question judge; do
    "${compose[@]}" run --rm "migrate-$service"
done
"${compose[@]}" exec -T mysql sh -c \
    'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" exec mysql --protocol=socket -u root < /opt/oj/runtime-grants.sql'
"${compose[@]}" exec -T mysql sh -c 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" exec mysql --protocol=socket -u root' <<SQL
CREATE USER '$OJ_QA_DB_USER'@'%' IDENTIFIED BY '$OJ_QA_DB_PASSWORD';
GRANT SELECT ON oj_judge.question_submit TO '$OJ_QA_DB_USER'@'%';
GRANT SELECT ON oj_judge.outbox TO '$OJ_QA_DB_USER'@'%';
GRANT SELECT ON oj_question.question TO '$OJ_QA_DB_USER'@'%';
GRANT SELECT ON oj_question.question_stat_applied TO '$OJ_QA_DB_USER'@'%';
SQL

if ! docker image inspect "$image" >/dev/null 2>&1; then docker pull "$image"; fi
"$python" -c 'import json, sys; print(json.dumps({"python": [sys.argv[1]]}))' "$image" > "$scratch/images.json"
cc -std=c17 -Wall -Wextra -Werror -O2 -static oj-code-sandbox/launcher.c -o "$scratch/launcher"
if ! sudo -n env TMPDIR="$scratch" OJ_SANDBOX_POLICY_IMAGES="$scratch/images.json" \
    OJ_SANDBOX_POLICY_LAUNCHER="$scratch/launcher" \
    python3 -m unittest discover -s tests/sandbox -v > "$reports/docker-policy.log" 2>&1; then
    cat "$reports/docker-policy.log" >&2
    exit 1
fi
sudo -n install -d -m 700 "$scratch/runner"
sudo -n bash -c '
    set -eu
    . "$1/runner.env"
    export OJ_SANDBOX_WORK="$1/runner" OJ_SANDBOX_IMAGES="$1/images.json" OJ_SANDBOX_LAUNCHER="$1/launcher"
    export OJ_SANDBOX_PORT="$2" OJ_SANDBOX_WORKER_ID="$3" OJ_SANDBOX_SLOTS=2
    printf "%s\n" "$$" > "$1/runner.pid"
    exec python3 oj-code-sandbox/runner.py
' bash "$scratch" "$OJ_SANDBOX_PORT" "$project" > "$reports/sandbox.log" 2>&1 &
runner_job=$!
ready=0
for attempt in {1..30}; do
    if [[ -f "$scratch/runner.pid" ]]; then runner_pid=$(cat "$scratch/runner.pid"); fi
    if [[ $(curl --silent --output /dev/null --write-out '%{http_code}' --max-time 1 \
        "http://127.0.0.1:$OJ_SANDBOX_PORT/" || true) == 501 ]]; then
        ready=1
        break
    fi
    if ! kill -0 "$runner_job" 2>/dev/null; then break; fi
    sleep 1
done
if (( ready != 1 )); then
    cat "$reports/sandbox.log" >&2
    exit 1
fi
python3 scripts/configure-judge-language.py python --digest "${image##*@}" --toolchain-version 'Python Docker smoke' \
    --env-file "$scratch/database.env" --project-name "$project"

# Run state-transition assertions before the background worker can claim these rows.
if ! OJ_JUDGE_MYSQL_TEST=1 sh mvnw --batch-mode -pl oj-backend \
    -Dtest=JudgeRepositoryMysqlTest -Djacoco.skip=true test > "$reports/judge-mysql.log" 2>&1; then
    cat "$reports/judge-mysql.log" >&2
    exit 1
fi
cp oj-backend/target/surefire-reports/TEST-com.oj.judge.JudgeRepositoryMysqlTest.xml "$reports/"

export OJ_SANDBOX_URL="http://127.0.0.1:$OJ_SANDBOX_PORT"
export OJ_SANDBOX_FIXTURES=false OJ_WORKER_CONCURRENCY=2 OJ_QUEUE_MODE=database
export OJ_CASES_DIRECTORY="$scratch/cases" OJ_BIND_ADDRESS=127.0.0.1
export OJ_DB_JDBC_PREFIX="jdbc:mysql://127.0.0.1:$OJ_MYSQL_PORT" SPRING_PROFILES_ACTIVE=default
sh scripts/start-local-backend.sh > "$reports/backend.log" 2>&1 &
backend_pid=$!
if ! curl --retry 20 --retry-connrefused --retry-delay 1 --max-time 3 --fail --silent --show-error \
        "$OJ_QA_URL/actuator/health" >/dev/null; then
    cat "$reports/backend.log" >&2
    exit 1
fi
"$python" - <<'PY'
import json
import os
import urllib.request

body = json.dumps({"userAccount": os.environ["OJ_QA_ADMIN_ACCOUNT"],
                   "userPassword": os.environ["OJ_QA_ADMIN_PASSWORD"]}).encode()
request = urllib.request.Request(os.environ["OJ_QA_URL"] + "/api/user/register",
                                 body, headers={"Content-Type": "application/json"})
with urllib.request.urlopen(request, timeout=5) as response:
    assert json.load(response)["code"] == 0
PY
python3 scripts/bootstrap-first-admin.py "$OJ_QA_ADMIN_ACCOUNT" --env-file "$scratch/database.env" \
    --project-name "$project"

api_status=0
browser_status=0
"$python" -m pytest tests/api --alluredir "$reports/allure-results" --clean-alluredir || api_status=$?
npm --prefix frontend run test:e2e:real || browser_status=$?
test "$api_status" -eq 0 && test "$browser_status" -eq 0
