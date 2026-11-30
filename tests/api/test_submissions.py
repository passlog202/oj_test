from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
import os
import time
import uuid

import allure
import pytest


FIXTURE_SOURCES = {
    "ACCEPTED": "public class Main { public static void main(String[] args) { } } // OJ_FIXTURE_ECHO",
    "WRONG_ANSWER": "public class Main { public static void main(String[] args) { } } // OJ_FIXTURE_WRONG",
    "COMPILE_ERROR": "public class Main { // OJ_FIXTURE_COMPILE_ERROR",
}
PYTHON_SOURCES = {
    "ACCEPTED": "import sys\nsys.stdout.buffer.write(sys.stdin.buffer.read())\n",
    "WRONG_ANSWER": "print('different')\n",
    "COMPILE_ERROR": "def incomplete(\n",
}
STATUS = {"ACCEPTED": 2, "WRONG_ANSWER": 3, "COMPILE_ERROR": 4}


def eventually(read, ready, timeout=20):
    deadline = time.monotonic() + timeout
    while True:
        value = read()
        if ready(value):
            return value
        if time.monotonic() >= deadline:
            raise AssertionError("Condition did not converge before timeout")
        time.sleep(0.2)


def submit(api, token, question, expected, path="/api/judge/submit", key=None):
    headers = {"Idempotency-Key": key or uuid.uuid4().hex}
    real = os.environ.get("OJ_QA_REAL_SANDBOX") == "1"
    sources = PYTHON_SOURCES if real else FIXTURE_SOURCES
    response = api.request("POST", path, token=token, headers=headers, json={
        "questionId": question, "language": "python" if real else "java", "code": sources[expected],
    })
    assert response.status_code == 202
    identifier = response.json()["data"]["submitId"]
    assert response.headers["Location"] == f"/api/judge/status/{identifier}"
    return identifier


def terminal(api, token, submission, expected):
    outcome = eventually(
        lambda: api.data("GET", f"/api/judge/status/{submission}", token=token),
        lambda value: value["status"] not in {"PENDING", "JUDGING"},
    )
    assert outcome["status"] == expected
    assert outcome["judgeInfo"]["reasonCode"] == expected


def assert_submission(db, submission, question, revision, expected, contest=None):
    rows = db("""
        SELECT question_id, question_revision_id, status, contest_id
        FROM oj_judge.question_submit WHERE id = %s
        """, submission)
    assert rows == ((int(question), int(revision), STATUS[expected], None if contest is None else int(contest)),)
    events = db("""
        SELECT event_type, COUNT(*) FROM oj_judge.outbox WHERE submit_id = %s GROUP BY event_type
        """, submission)
    assert dict(events) == ({"JUDGE_SUBMIT": 1, "JUDGE_FINISHED": 1} if contest is None else {"JUDGE_SUBMIT": 1})
    allure.attach(str({"submission": submission, "verdict": expected, "events": dict(events)}),
                  "MySQL 提交与 Outbox 对账", allure.attachment_type.TEXT)


@allure.feature("练题判题")
def test_practice_idempotency_and_statistics(api, db, reader, published_question):
    question, revision = published_question
    key = uuid.uuid4().hex
    submission = submit(api, reader, question, "ACCEPTED", key=key)
    assert submit(api, reader, question, "ACCEPTED", key=key) == submission
    terminal(api, reader, submission, "ACCEPTED")
    assert_submission(db, submission, question, revision, "ACCEPTED")
    applied = eventually(
        lambda: db("SELECT question_id, accepted FROM oj_question.question_stat_applied WHERE submit_id=%s", submission),
        bool,
    )
    assert applied == ((int(question), 1),)
    assert db("SELECT submit_num, accepted_num FROM oj_question.question WHERE id=%s", question) == ((1, 1),)
    stats = api.data("GET", f"/api/question/{question}", token=reader)
    assert (stats["submitNum"], stats["acceptedNum"]) == (1, 1)


@pytest.mark.security
@allure.feature("定时竞赛")
def test_freeze_reveal_and_practice_stats_isolation(api, db, admin, reader, new_reader, published_question):
    observer = new_reader()
    question, revision = published_question
    now = datetime.now(timezone.utc)

    def at(seconds):
        return (now + timedelta(seconds=seconds)).isoformat(timespec="milliseconds")

    contest = api.data("POST", "/api/contest", status=201, token=admin, json={
        "title": "QA freeze " + uuid.uuid4().hex[:10], "questionIds": [question],
        "startTime": at(4), "freezeTime": at(12), "endTime": at(20),
    })["id"]
    path = f"/api/contest/{contest}"
    api.data("POST", path + "/publish", token=admin, json={"expectedVersion": 1})
    api.data("POST", path + "/join", token=reader)

    def board(token=reader, suffix=""):
        return api.data("GET", path + "/leaderboard" + suffix, token=token)

    eventually(board, lambda value: value["state"] == "RUNNING")
    wrong = submit(api, reader, question, "WRONG_ANSWER", path + "/submit")
    terminal(api, reader, wrong, "WRONG_ANSWER")
    eventually(board, lambda value: value["state"] == "FROZEN")
    keys = [uuid.uuid4().hex for _ in range(2)]
    with ThreadPoolExecutor(max_workers=2) as pool:
        futures = [pool.submit(submit, api, reader, question, "ACCEPTED", path + "/submit", key) for key in keys]
        accepted_ids = [future.result() for future in futures]
    assert len(set(accepted_ids)) == 2
    for submission in accepted_ids:
        terminal(api, reader, submission, "ACCEPTED")
        assert_submission(db, submission, question, revision, "ACCEPTED", contest)
    accepted = accepted_ids[0]
    assert_submission(db, wrong, question, revision, "WRONG_ANSWER", contest)
    assert db("SELECT submit_num, accepted_num FROM oj_question.question WHERE id=%s", question) == ((0, 0),)

    public = board(observer)
    assert public["masked"]
    assert board()["records"] == public["records"]
    assert board(admin)["records"] == public["records"]
    api.data("GET", f"/api/judge/status/{accepted}", token=observer, status=404)
    api.data("GET", f"/api/judge/detail/{accepted}", token=observer, status=404)
    listing = api.data("GET", "/api/judge/list", token=observer, params={"questionId": question})
    assert listing["total"] == 0
    assert public["records"][0]["solvedCount"] == 0
    assert public["records"][0]["problems"][0]["frozenAttempts"] == 2
    private = board(admin, "/admin")
    assert not private["masked"]
    assert private["records"][0]["solvedCount"] == 1
    assert private["records"][0]["totalPenaltyMinutes"] == 20

    eventually(board, lambda value: value["state"] == "ENDED")
    api.data("POST", path + "/unfreeze", token=admin)
    assert board()["records"] == private["records"]
