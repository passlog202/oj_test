"""OWASP API access-control, BOLA/IDOR, session, and injection resilience suite."""
from datetime import datetime, timedelta, timezone
import os
import uuid

import allure
import pytest


def sample_submission(question):
    real = os.environ.get("OJ_QA_REAL_SANDBOX") == "1"
    return {
        "questionId": question,
        "language": "python" if real else "java",
        "code": (
            "import sys\nsys.stdout.buffer.write(sys.stdin.buffer.read())\n"
            if real
            else "public class Main { public static void main(String[] args) { } } // OJ_FIXTURE_ECHO"
        ),
    }


@pytest.mark.security
@allure.feature("接口访问控制")
@pytest.mark.parametrize(("method", "path", "options"), [
    ("GET", "/api/contest/list", {"params": {"includeDrafts": "true"}}),
    ("GET", "/api/judge/list/all", {}),
    ("GET", "/api/user/list", {}),
    ("POST", "/api/user/admin/register", {"json": {"userAccount": "sec-admin-" + uuid.uuid4().hex[:8],
                                                   "userPassword": uuid.uuid4().hex}}),
    ("POST", "/api/question", {"json": {"title": "Unauthorized draft", "content": "x", "tags": ["sec"]}}),
    ("GET", "/api/contest/1/leaderboard/admin", {}),
    ("POST", "/api/contest/1/unfreeze", {}),
    ("POST", "/api/contest/1/publish", {"json": {"expectedVersion": 1}}),
])
def test_administrator_actions_require_admin_role(api, reader, method, path, options):
    api.data(method, path, token=reader, status=403, **options)


@pytest.mark.security
@allure.feature("接口访问控制")
def test_draft_and_upcoming_problem_visibility(api, admin, reader, published_question):
    question, _ = published_question
    now = datetime.now(timezone.utc)
    contest = api.data("POST", "/api/contest", token=admin, status=201, json={
        "title": "QA policy " + uuid.uuid4().hex[:10], "questionIds": [question],
        "startTime": (now + timedelta(minutes=2)).isoformat(timespec="milliseconds"),
        "endTime": (now + timedelta(minutes=3)).isoformat(timespec="milliseconds"),
    })["id"]
    path = f"/api/contest/{contest}"
    api.data("GET", path, token=reader, status=404)
    api.data("GET", path + "/leaderboard", token=reader, status=404)
    api.data("POST", path + "/publish", token=admin, json={"expectedVersion": 1})
    detail = api.data("GET", path, token=reader)
    assert detail["contest"]["state"] == "UPCOMING"
    assert detail["problems"] == []
    api.data("GET", f"{path}/questions/{question}", token=reader, status=404)


@pytest.mark.security
@allure.feature("接口访问控制")
def test_internal_revision_is_not_exposed_in_public_session(api, reader, published_question):
    question, _ = published_question
    response = api.request("GET", f"/inner/question/{question}/contest-statement", token=reader)
    assert response.status_code in (401, 404)
    assert response.json()["data"] is None


@pytest.mark.security
@allure.feature("OWASP API1 对象级越权防护")
def test_submission_bola_idor_isolation_between_users(api, admin, reader, new_reader, published_question):
    other_user = new_reader()
    question, _ = published_question
    created = api.data(
        "POST",
        "/api/judge/submit",
        token=reader,
        status=202,
        headers={"Idempotency-Key": uuid.uuid4().hex},
        json=sample_submission(question),
    )
    submit_id = created["submitId"]

    api.data("GET", f"/api/judge/status/{submit_id}", token=other_user, status=404)
    api.data("GET", f"/api/judge/detail/{submit_id}", token=other_user, status=404)
    other_list = api.data("GET", "/api/judge/list", token=other_user, params={"questionId": question})
    assert other_list["total"] == 0
    assert all(row["submitId"] != submit_id for row in other_list["records"])

    admin_detail = api.data("GET", f"/api/judge/detail/{submit_id}", token=admin)
    assert admin_detail["submitId"] == submit_id


@pytest.mark.security
@allure.feature("OWASP API5 竞赛准入安全")
def test_contest_submission_admission_enforces_join_and_start_window(api, admin, reader, published_question):
    question, _ = published_question
    now = datetime.now(timezone.utc)
    contest = api.data("POST", "/api/contest", token=admin, status=201, json={
        "title": "QA admission " + uuid.uuid4().hex[:10],
        "questionIds": [question],
        "startTime": (now + timedelta(minutes=2)).isoformat(timespec="milliseconds"),
        "endTime": (now + timedelta(minutes=4)).isoformat(timespec="milliseconds"),
    })["id"]
    submit_path = f"/api/contest/{contest}/submit"

    api.data(
        "POST",
        submit_path,
        token=reader,
        status=404,
        headers={"Idempotency-Key": uuid.uuid4().hex},
        json=sample_submission(question),
    )

    api.data("POST", f"/api/contest/{contest}/publish", token=admin, json={"expectedVersion": 1})

    not_joined = api.data(
        "POST",
        submit_path,
        token=reader,
        status=403,
        headers={"Idempotency-Key": uuid.uuid4().hex},
        json=sample_submission(question),
    )
    assert not_joined == {"reasonCode": "CONTEST_NOT_JOINED"}

    api.data("POST", f"/api/contest/{contest}/join", token=reader)
    not_started = api.data(
        "POST",
        submit_path,
        token=reader,
        status=403,
        headers={"Idempotency-Key": uuid.uuid4().hex},
        json=sample_submission(question),
    )
    assert not_started == {"reasonCode": "CONTEST_NOT_STARTED"}


@pytest.mark.security
@allure.feature("OWASP API2 会话与请求头安全")
def test_forged_tokens_spoofed_headers_and_revoked_sessions_rejected(api, reader, new_reader):
    for header_value in ("", "Basic dXNlcjpwYXNz", "Bearer forged-token-12345", "Bearer "):
        response = api.request("GET", "/api/user/current", headers={"Authorization": header_value})
        assert response.status_code == 401

    spoofed = api.request(
        "GET",
        "/api/user/list",
        token=reader,
        headers={
            "X-User-Id": "1",
            "X-User-Role": "admin",
            "X-Gateway-Token": "forged-gateway-secret",
        },
    )
    assert spoofed.status_code == 403

    disposable = new_reader()
    current = api.data("GET", "/api/user/current", token=disposable)
    assert current["userRole"] == "user"
    api.data("POST", "/api/user/logout", token=disposable, status=200)
    revoked = api.request("GET", "/api/user/current", token=disposable)
    assert revoked.status_code == 401


@pytest.mark.security
@allure.feature("OWASP API8 注入与存储型脚本防护")
def test_sql_injection_and_xss_payloads_handled_safely_without_5xx(api, new_reader):
    account_token = new_reader()
    for sqli in ("' OR '1'='1", '") UNION SELECT 1,2,3 --', "%' AND SLEEP(1)=0 --"):
        res = api.request("GET", "/api/question/list", token=account_token, params={"title": sqli, "tag": sqli})
        assert res.status_code == 200
        assert res.json()["code"] == 0

    xss_bio = "<script>window.__pwned = true</script><img src=x onerror=alert(1)>"
    updated = api.data("PUT", "/api/user/profile", token=account_token, json={
        "userName": "SafeUser_" + uuid.uuid4().hex[:6],
        "userAvatar": None,
        "userProfile": xss_bio,
    })
    assert updated["userProfile"] == xss_bio
