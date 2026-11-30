"""Run the trusted-fixture backend acceptance path against a local test database."""
import argparse
import concurrent.futures
from datetime import datetime, timedelta, timezone
import json
import os
import time
import urllib.error
import urllib.request
import uuid


BASE_URL = os.environ.get("OJ_SMOKE_URL", "http://127.0.0.1:8100")
FIXTURES = {
    "ACCEPTED": "public class Main { public static void main(String[] args) { } } // OJ_FIXTURE_ECHO",
    "WRONG_ANSWER": "public class Main { public static void main(String[] args) { } } // OJ_FIXTURE_WRONG",
    "COMPILE_ERROR": "public class Main { // OJ_FIXTURE_COMPILE_ERROR",
}


def call(method, path, *, token=None, body=None, key=None, status=200, declared_size=None):
    headers = {"Accept": "application/json"}
    if token:
        headers["Authorization"] = f"Bearer {token}"
    if key:
        headers["Idempotency-Key"] = key
    payload = None
    if body is not None:
        headers["Content-Type"] = "application/json"
        payload = json.dumps(body).encode("utf-8")
    if declared_size is not None:
        headers["Content-Length"] = str(declared_size)
    request = urllib.request.Request(BASE_URL + path, data=payload, headers=headers, method=method)
    try:
        response = urllib.request.urlopen(request, timeout=10)
    except urllib.error.HTTPError as error:
        response = error
    with response:
        text = response.read()
        if response.code != status:
            raise AssertionError(f"{method} {path}: expected {status}, got {response.code}")
        result = json.loads(text)
        assert result["code"] == (0 if status < 400 else status * 100)
        return result, response.headers


def login(account, password):
    body = {"userAccount": account, "userPassword": password}
    return call("POST", "/api/user/login", body=body)[0]["data"]["token"]


def create_reader():
    account = "reader-" + uuid.uuid4().hex[:10]
    password = uuid.uuid4().hex
    call("POST", "/api/user/register", body={"userAccount": account, "userPassword": password})
    return login(account, password)


def wait_status(path, token, expected):
    for _ in range(40):
        result, headers = call("GET", path, token=token)
        assert headers["Cache-Control"] == "no-store"
        data = result["data"]
        if data["status"] not in ("PENDING", "JUDGING"):
            assert data["status"] == expected, data
            info = data["judgeInfo"]
            assert info["reasonCode"] == expected and isinstance(info["message"], str)
            assert isinstance(info["passedCount"], int) and isinstance(info["totalCount"], int)
            assert all(info[key] is None or isinstance(info[key], int) for key in ("time", "memory"))
            return data
        assert data["judgeInfo"] is None
        time.sleep(0.3)
    raise AssertionError("Submission did not reach a terminal status")


def main():
    admin = login(os.environ["OJ_SMOKE_ADMIN_ACCOUNT"], os.environ["OJ_SMOKE_ADMIN_PASSWORD"])
    reader = create_reader()
    outsider = create_reader()
    fields = {"title": "Smoke " + uuid.uuid4().hex[:10], "content": "Echo.",
              "tags": ["smoke"], "difficulty": 0}
    call("POST", "/api/question", token=reader, body=fields, status=403)
    created, headers = call("POST", "/api/question", token=admin, body=fields, status=201)
    qid = created["data"]["questionId"]
    qpath = f"/api/question/{qid}"
    call("GET", "/api/question/admin/list", token=reader, status=403)
    drafts = call("GET", "/api/question/admin/list", token=admin)[0]["data"]["records"]
    assert any(item["questionId"] == qid and item["publicationStatus"] == "DRAFT" for item in drafts)
    call("GET", qpath, token=reader, status=404)
    path = headers["Location"]
    call("GET", path, token=reader, status=403)
    call("PUT", qpath + "/draft/cases", token=admin, body={
        "expectedDraftVersion": 1, "timeLimitMs": 1000, "memoryLimitKiB": 65536,
        "cases": [{"input": "hello\n", "expectedOutput": "hello"}],
    })
    publish = {"expectedDraftVersion": 2, "expectedPublicationVersion": 0}
    revision = call("POST", qpath + "/publish", token=admin, body=publish)[0]["data"]
    assert call("POST", qpath + "/publish", token=admin, body=publish)[0]["data"] == revision
    detail = call("GET", qpath, token=reader)[0]["data"]
    assert detail["timeLimitMs"] == 1000 and detail["memoryLimitKiB"] == 65536
    listed = call("GET", "/api/question/list?tag=smoke", token=reader)[0]["data"]
    item = next(item for item in listed["records"] if item["id"] == qid)
    assert item["content"] is None and "timeLimitMs" not in item and "memoryLimitKiB" not in item
    internal_status = 404 if os.environ.get("OJ_SMOKE_GATEWAY") == "true" else 401
    call("GET", f"/inner/question/{qid}/revisions/{revision['publishedRevisionId']}/cases", status=internal_status)
    call("PUT", qpath + "/draft", token=admin, body=dict(fields, expectedDraftVersion=1), status=409)

    submit_path = "/api/judge/submit"
    accepted_source = {"questionId": qid, "language": "java", "code": FIXTURES["ACCEPTED"]}
    key = uuid.uuid4().hex
    with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
        requests = [pool.submit(call, "POST", submit_path, token=reader, body=accepted_source,
                                key=key, status=202) for _ in range(2)]
        first, second = [item.result() for item in requests]
    assert first[0]["data"] == second[0]["data"]
    conflict, _ = call("POST", submit_path, token=reader, body=dict(accepted_source, code="different"),
                       key=key, status=409)
    assert conflict["data"]["reasonCode"] == "IDEMPOTENCY_KEY_REUSED"
    call("POST", submit_path, token=reader, body=dict(accepted_source, code="你" * 21846),
         key=uuid.uuid4().hex, status=400)
    call("GET", first[1]["Location"], token=outsider, status=404)
    result = wait_status(first[1]["Location"], reader, "ACCEPTED")
    submit_id = result["submitId"]
    assert first[1]["Location"] == f"/api/judge/status/{submit_id}"
    detail = call("GET", f"/api/judge/detail/{submit_id}", token=reader)[0]["data"]
    assert detail["createdAt"].endswith("Z")
    assert datetime.fromisoformat(detail["createdAt"]).utcoffset().total_seconds() == 0
    for verdict in ("WRONG_ANSWER", "COMPILE_ERROR"):
        _, location = call("POST", submit_path, token=reader, key=uuid.uuid4().hex,
                           body=dict(accepted_source, code=FIXTURES[verdict]), status=202)
        wait_status(location["Location"], reader, verdict)
    for _ in range(40):
        item = call("GET", qpath, token=reader)[0]["data"]
        if item["submitNum"] == 3 and item["acceptedNum"] == 1:
            break
        time.sleep(0.25)
    else:
        raise AssertionError("Terminal events did not reach question statistics")

    call("POST", qpath + "/offline", token=admin, body={"expectedPublicationVersion": 1})
    call("GET", qpath, token=reader, status=404)
    # This boundary is checked from Content-Length before Tomcat reads the body.
    call("PUT", qpath + "/draft/cases", token=admin, declared_size=16 * 1024 * 1024 + 1, status=413)
    call("POST", qpath + "/publish", token=admin, body=publish, status=409)
    call("POST", submit_path, token=reader, body=accepted_source, key=key, status=202)
    call("POST", "/api/user/logout", token=reader)
    call("GET", "/api/user/current", token=reader, status=401)
    print("Backend smoke passed: auth, publication, concurrent idempotency, AC/WA/CE, statistics and offline.")


def contest_data(method, path, token, **kwargs):
    result, headers = call(method, path, token=token, **kwargs)
    if method == "GET" and "/leaderboard" in path and kwargs.get("status", 200) == 200:
        assert headers["Cache-Control"] == "no-store"
    return result["data"]


def wait_for_contest_state(path, token, state):
    deadline = time.monotonic() + 30
    while time.monotonic() < deadline:
        board = contest_data("GET", path + "/leaderboard", token)
        if board["state"] == state:
            return board
        time.sleep(0.2)
    raise AssertionError(f"Contest did not reach {state}")


def contest_smoke():
    admin = login(os.environ["OJ_SMOKE_ADMIN_ACCOUNT"], os.environ["OJ_SMOKE_ADMIN_PASSWORD"])
    first = create_reader()
    second = create_reader()
    outsider = create_reader()
    first_id = contest_data("GET", "/api/user/current", first)["id"]
    second_id = contest_data("GET", "/api/user/current", second)["id"]
    title = "Contest smoke " + uuid.uuid4().hex[:10]
    fields = {"title": title, "content": "Echo.", "tags": ["contest-smoke"], "difficulty": 0}
    question_id = contest_data("POST", "/api/question", admin, body=fields, status=201)["questionId"]
    qpath = f"/api/question/{question_id}"
    contest_data("PUT", qpath + "/draft/cases", admin, body={
        "expectedDraftVersion": 1, "timeLimitMs": 1000, "memoryLimitKiB": 65536,
        "cases": [{"input": "hello", "expectedOutput": "hello"}],
    })
    pinned = contest_data("POST", qpath + "/publish", admin, body={
        "expectedDraftVersion": 2, "expectedPublicationVersion": 0,
    })["publishedRevisionId"]

    now = datetime.now(timezone.utc)
    start, freeze, end, auto_reveal = (
        (now + timedelta(seconds=seconds)).isoformat(timespec="milliseconds").replace("+00:00", "Z")
        for seconds in (6, 15, 24, 28)
    )
    body = {"title": title, "startTime": start, "freezeTime": freeze, "endTime": end,
            "questionIds": [question_id]}
    contest_data("POST", "/api/contest", first, body=body, status=403)
    contest_data("POST", "/api/contest", admin, body={**body, "freezeTime": start}, status=400)
    draft = contest_data("POST", "/api/contest", admin, body=body, status=201)
    auto_draft = contest_data("POST", "/api/contest", admin,
                              body={**body, "title": title + " auto", "unfreezeTime": auto_reveal}, status=201)
    path = f"/api/contest/{draft['id']}"
    auto_path = f"/api/contest/{auto_draft['id']}"
    problem_path = path + f"/questions/{question_id}"
    submit_path = path + "/submit"
    contest_data("GET", path, first, status=404)
    contest_data("GET", "/api/contest/list?includeDrafts=true", first, status=403)
    assert contest_data("GET", path, admin)["contest"]["state"] == "DRAFT"
    contest_data("POST", path + "/publish", admin, body={"expectedVersion": 9}, status=409)
    for contest_path in (path, auto_path):
        assert contest_data("POST", contest_path + "/publish", admin,
                            body={"expectedVersion": 1})["state"] == "UPCOMING"
    assert contest_data("GET", path, first)["problems"] == []
    contest_data("GET", problem_path, first, status=404)
    for user in (first, second):
        assert contest_data("POST", path + "/join", user) == {"joined": True}
    assert contest_data("POST", path + "/join", first) == {"joined": True}
    source = {"questionId": question_id, "language": "java", "code": FIXTURES["ACCEPTED"]}
    invalid = contest_data("POST", submit_path, first, body=source, key=uuid.uuid4().hex, status=403)
    assert invalid["reasonCode"] == "CONTEST_NOT_STARTED"
    contest_data("POST", path + "/unfreeze", admin, status=409)
    contest_data("PUT", qpath + "/draft", admin, body={
        **fields, "title": title + " revised", "expectedDraftVersion": 2,
    })
    revised = contest_data("POST", qpath + "/publish", admin, body={
        "expectedDraftVersion": 3, "expectedPublicationVersion": 1,
    })["publishedRevisionId"]
    assert revised != pinned

    wait_for_contest_state(path, first, "RUNNING")
    assert contest_data("GET", problem_path, first)["revisionId"] == pinned
    denied = contest_data("POST", submit_path, outsider, body=source, key=uuid.uuid4().hex, status=403)
    assert denied["reasonCode"] == "CONTEST_NOT_JOINED"
    contest_data("POST", submit_path, first, body={**source, "questionId": "9223372036854775807"},
                 key=uuid.uuid4().hex, status=404)

    def submit(user, verdict, key):
        payload = {**source, "code": FIXTURES[verdict]}
        return call("POST", submit_path, token=user, body=payload, key=key, status=202)

    for verdict in ("WRONG_ANSWER", "COMPILE_ERROR"):
        _, headers = submit(first, verdict, uuid.uuid4().hex)
        wait_status(headers["Location"], first, verdict)
    key = uuid.uuid4().hex
    with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
        results = list(pool.map(lambda _: submit(first, "ACCEPTED", key), range(2)))
    assert results[0][0] == results[1][0]
    wait_status(results[0][1]["Location"], first, "ACCEPTED")
    practice_conflict = contest_data("POST", "/api/judge/submit", first, body=source, key=key, status=409)
    assert practice_conflict["reasonCode"] == "IDEMPOTENCY_KEY_REUSED"
    live = contest_data("GET", path + "/leaderboard?pageSize=1", first)
    assert live["records"][0]["userId"] == first_id and live["records"][0]["totalPenaltyMinutes"] == 20
    assert live["total"] == 2

    wait_for_contest_state(path, first, "FROZEN")
    frozen_key = uuid.uuid4().hex
    _, headers = submit(second, "ACCEPTED", frozen_key)
    accepted = wait_status(headers["Location"], second, "ACCEPTED")
    detail = contest_data("GET", f"/api/judge/detail/{accepted['submitId']}", second)
    assert detail["contestId"] == draft["id"]
    contest_data("GET", headers["Location"], outsider, status=404)
    contest_data("GET", path + "/leaderboard/admin", first, status=403)
    contest_data("POST", path + "/unfreeze", first, status=403)
    official = contest_data("GET", path + "/leaderboard/admin", admin)
    public = contest_data("GET", path + "/leaderboard", first)
    assert contest_data("GET", path + "/leaderboard", admin)["records"] == public["records"]
    assert public["masked"] and public["records"][0]["userId"] == first_id
    masked = public["records"][1]
    assert masked["userId"] == second_id and masked["solvedCount"] == 0
    assert masked["problems"][0] == {"questionId": question_id, "state": "PENDING_FROZEN",
                                      "wrongAttempts": 0, "penaltyMinutes": None, "frozenAttempts": 1}
    assert not official["masked"] and official["records"][0]["userId"] == second_id
    assert official["records"][0]["solvedCount"] == 1
    question = contest_data("GET", qpath, outsider)
    assert question["acceptedNum"] == question["submitNum"] == 0
    assert contest_data("GET", "/api/judge/list?questionId=" + question_id, outsider)["total"] == 0

    ended = wait_for_contest_state(path, first, "ENDED")
    assert ended["masked"] and ended["records"] == public["records"]
    rejected = contest_data("POST", submit_path, second, body=source, key=uuid.uuid4().hex, status=403)
    assert rejected["reasonCode"] == "CONTEST_ENDED"
    assert submit(second, "ACCEPTED", frozen_key)[1]["Location"] == headers["Location"]
    revealed = contest_data("POST", path + "/unfreeze", admin)
    assert revealed["state"] == "UNFROZEN"
    assert contest_data("POST", path + "/unfreeze", admin) == revealed
    assert contest_data("GET", path + "/leaderboard", first)["records"] == official["records"]
    auto = wait_for_contest_state(auto_path, first, "UNFROZEN")
    assert not auto["masked"]
    print("Contest smoke passed: timing, stable revision, scoring, concurrent idempotency, freeze and reveal.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--contest", action="store_true", help="Run the timed contest acceptance flow.")
    if parser.parse_args().contest:
        contest_smoke()
    else:
        main()
