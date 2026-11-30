from datetime import datetime, timedelta, timezone
import os
import uuid

import allure
from hypothesis import given, settings, strategies as st
import pytest

from schemathesis.checks import content_type_conformance, response_schema_conformance, status_code_conformance


def sample_submission(question, marker="alpha"):
    real = os.environ.get("OJ_QA_REAL_SANDBOX") == "1"
    return {
        "questionId": question,
        "language": "python" if real else "java",
        "code": (
            f"# {marker}\nimport sys\nsys.stdout.buffer.write(sys.stdin.buffer.read())\n"
            if real
            else f"public class Main {{ public static void main(String[] args) {{ }} }} // OJ_FIXTURE_ECHO {marker}"
        ),
    }


@allure.feature("OpenAPI 契约")
@pytest.mark.parametrize("path", [
    "/api/contest/list",
    "/api/question/list",
    "/api/user/current",
    "/api/judge/languages",
    "/api/judge/list",
])
def test_authenticated_endpoints_require_session(api, contract, path):
    response = api.request("GET", path)
    assert response.status_code == 401
    validate(contract[path]["GET"].Case(), response)


@allure.feature("OpenAPI 契约")
@pytest.mark.parametrize("path", ["/api/contest/list", "/api/question/list"])
@settings(max_examples=20, deadline=None, derandomize=True)
@given(current=st.integers(min_value=1, max_value=8), page_size=st.integers(min_value=1, max_value=100))
def test_paginated_records_follow_contract(api, contract, admin, path, current, page_size):
    query = {"current": current, "pageSize": page_size}
    response = api.request("GET", path, token=admin, params=query)
    assert response.status_code == 200
    validate(contract[path]["GET"].Case(query=query), response)
    page = response.json()["data"]
    assert (page["current"], page["pageSize"]) == (current, page_size)
    identifiers = [row["id"] for row in page["records"]]
    expected_count = max(0, min(page_size, page["total"] - (current - 1) * page_size))
    assert len(identifiers) == len(set(identifiers)) == expected_count


@allure.feature("OpenAPI 契约")
@pytest.mark.parametrize("path", ["/api/contest/list", "/api/question/list"])
@pytest.mark.parametrize("current", [2_147_483_647, 2_147_483_648])
def test_pagination_limit_matches_contract(api, contract, admin, path, current):
    query = {"current": current, "pageSize": 1}
    operation = contract[path]["GET"]
    advertised = operation.get_parameter("current", "query").is_valid(current)
    response = api.request("GET", path, token=admin, params=query)
    assert response.status_code == (200 if advertised else 400)
    validate(operation.Case(query=query), response)


@allure.feature("OpenAPI 契约")
@pytest.mark.parametrize("fraction", ["123", "123000", "1234"])
def test_schedule_precision_matches_contract(api, contract, admin, published_question, fraction):
    now = datetime.now(timezone.utc)
    start = (now + timedelta(minutes=1)).strftime("%Y-%m-%dT%H:%M:%S") + "." + fraction + "Z"
    end = (now + timedelta(minutes=2)).isoformat(timespec="milliseconds")
    payload = {"title": "QA schedule " + uuid.uuid4().hex[:10],
               "questionIds": [published_question[0]], "startTime": start, "endTime": end}
    operation = contract["/api/contest"]["POST"]
    advertised = operation.get_body_for_media_type("application/json").is_valid(payload)
    response = api.request("POST", "/api/contest", token=admin, json=payload)
    assert response.status_code == (201 if advertised else 400)
    validate(operation.Case(body=payload), response)


@allure.feature("OpenAPI 契约")
def test_user_lifecycle_endpoints_conform_to_openapi_contract(api, contract, admin):
    account = "contract-" + uuid.uuid4().hex[:12]
    password = uuid.uuid4().hex
    reg_body = {"userAccount": account, "userPassword": password}

    reg_res = api.request("POST", "/api/user/register", json=reg_body)
    assert reg_res.status_code == 200
    validate(contract["/api/user/register"]["POST"].Case(body=reg_body), reg_res)

    dup_res = api.request("POST", "/api/user/register", json=reg_body)
    assert dup_res.status_code == 409
    validate(contract["/api/user/register"]["POST"].Case(body=reg_body), dup_res)

    bad_login_body = {"userAccount": account, "userPassword": "wrong-password-123"}
    bad_login = api.request("POST", "/api/user/login", json=bad_login_body)
    assert bad_login.status_code == 401
    validate(contract["/api/user/login"]["POST"].Case(body=bad_login_body), bad_login)

    login_res = api.request("POST", "/api/user/login", json=reg_body)
    assert login_res.status_code == 200
    validate(contract["/api/user/login"]["POST"].Case(body=reg_body), login_res)
    token = login_res.json()["data"]["token"]

    current_res = api.request("GET", "/api/user/current", token=token)
    assert current_res.status_code == 200
    validate(contract["/api/user/current"]["GET"].Case(), current_res)
    user_id = current_res.json()["data"]["id"]

    profile_body = {"userName": "ContractUser", "userAvatar": None, "userProfile": "Schema checked"}
    profile_res = api.request("PUT", "/api/user/profile", token=token, json=profile_body)
    assert profile_res.status_code == 200
    validate(contract["/api/user/profile"]["PUT"].Case(body=profile_body), profile_res)

    public_res = api.request("GET", f"/api/user/{user_id}", token=token)
    assert public_res.status_code == 200
    validate(contract["/api/user/{id}"]["GET"].Case(path_parameters={"id": user_id}), public_res)

    users_query = {"current": 1, "pageSize": 10}
    users_res = api.request("GET", "/api/user/list", token=admin, params=users_query)
    assert users_res.status_code == 200
    validate(contract["/api/user/list"]["GET"].Case(query=users_query), users_res)

    logout_res = api.request("POST", "/api/user/logout", token=token)
    assert logout_res.status_code == 200
    validate(contract["/api/user/logout"]["POST"].Case(), logout_res)


@allure.feature("OpenAPI 契约")
def test_question_and_judge_endpoints_conform_to_openapi_contract(api, contract, admin, reader, published_question):
    question, _ = published_question

    q_res = api.request("GET", f"/api/question/{question}", token=reader)
    assert q_res.status_code == 200
    validate(contract["/api/question/{id}"]["GET"].Case(path_parameters={"id": question}), q_res)

    missing_q = api.request("GET", "/api/question/999999999", token=reader)
    assert missing_q.status_code == 404
    validate(contract["/api/question/{id}"]["GET"].Case(path_parameters={"id": "999999999"}), missing_q)

    lang_res = api.request("GET", "/api/judge/languages", token=reader)
    assert lang_res.status_code == 200
    validate(contract["/api/judge/languages"]["GET"].Case(), lang_res)

    idem_key = uuid.uuid4().hex
    sub_body = sample_submission(question, "v1")
    sub_res = api.request(
        "POST",
        "/api/judge/submit",
        token=reader,
        headers={"Idempotency-Key": idem_key},
        json=sub_body,
    )
    assert sub_res.status_code == 202
    validate(
        contract["/api/judge/submit"]["POST"].Case(headers={"Idempotency-Key": idem_key}, body=sub_body),
        sub_res,
    )
    submit_id = sub_res.json()["data"]["submitId"]

    conflict_body = sample_submission(question, "mutated-v2")
    conflict_res = api.request(
        "POST",
        "/api/judge/submit",
        token=reader,
        headers={"Idempotency-Key": idem_key},
        json=conflict_body,
    )
    assert conflict_res.status_code == 409
    validate(
        contract["/api/judge/submit"]["POST"].Case(headers={"Idempotency-Key": idem_key}, body=conflict_body),
        conflict_res,
    )

    status_res = api.request("GET", f"/api/judge/status/{submit_id}", token=reader)
    assert status_res.status_code == 200
    validate(contract["/api/judge/status/{id}"]["GET"].Case(path_parameters={"id": submit_id}), status_res)

    detail_res = api.request("GET", f"/api/judge/detail/{submit_id}", token=reader)
    assert detail_res.status_code == 200
    validate(contract["/api/judge/detail/{id}"]["GET"].Case(path_parameters={"id": submit_id}), detail_res)

    my_list_res = api.request("GET", "/api/judge/list", token=reader, params={"current": 1, "questionId": question})
    assert my_list_res.status_code == 200
    validate(
        contract["/api/judge/list"]["GET"].Case(query={"current": 1, "questionId": question}),
        my_list_res,
    )

    all_list_res = api.request("GET", "/api/judge/list/all", token=admin, params={"current": 1, "questionId": question})
    assert all_list_res.status_code == 200
    validate(
        contract["/api/judge/list/all"]["GET"].Case(query={"current": 1, "questionId": question}),
        all_list_res,
    )


@allure.feature("OpenAPI 契约")
def test_contest_lifecycle_endpoints_conform_to_openapi_contract(api, contract, admin, reader, published_question):
    question, _ = published_question
    now = datetime.now(timezone.utc)
    create_body = {
        "title": "QA contract contest " + uuid.uuid4().hex[:8],
        "questionIds": [question],
        "startTime": (now + timedelta(minutes=2)).isoformat(timespec="milliseconds"),
        "endTime": (now + timedelta(minutes=5)).isoformat(timespec="milliseconds"),
    }
    create_res = api.request("POST", "/api/contest", token=admin, json=create_body)
    assert create_res.status_code == 201
    validate(contract["/api/contest"]["POST"].Case(body=create_body), create_res)
    contest_id = create_res.json()["data"]["id"]

    stale_pub = api.request("POST", f"/api/contest/{contest_id}/publish", token=admin, json={"expectedVersion": 99})
    assert stale_pub.status_code == 409
    validate(
        contract["/api/contest/{id}/publish"]["POST"].Case(
            path_parameters={"id": contest_id}, body={"expectedVersion": 99}
        ),
        stale_pub,
    )

    pub_res = api.request("POST", f"/api/contest/{contest_id}/publish", token=admin, json={"expectedVersion": 1})
    assert pub_res.status_code == 200
    validate(
        contract["/api/contest/{id}/publish"]["POST"].Case(
            path_parameters={"id": contest_id}, body={"expectedVersion": 1}
        ),
        pub_res,
    )

    detail_res = api.request("GET", f"/api/contest/{contest_id}", token=reader)
    assert detail_res.status_code == 200
    validate(contract["/api/contest/{id}"]["GET"].Case(path_parameters={"id": contest_id}), detail_res)

    join_res = api.request("POST", f"/api/contest/{contest_id}/join", token=reader)
    assert join_res.status_code == 200
    validate(contract["/api/contest/{id}/join"]["POST"].Case(path_parameters={"id": contest_id}), join_res)

    board_res = api.request("GET", f"/api/contest/{contest_id}/leaderboard", token=reader)
    assert board_res.status_code == 200
    validate(contract["/api/contest/{id}/leaderboard"]["GET"].Case(path_parameters={"id": contest_id}), board_res)

    admin_board_res = api.request("GET", f"/api/contest/{contest_id}/leaderboard/admin", token=admin)
    assert admin_board_res.status_code == 200
    validate(
        contract["/api/contest/{id}/leaderboard/admin"]["GET"].Case(path_parameters={"id": contest_id}),
        admin_board_res,
    )


@allure.feature("OpenAPI 契约")
@pytest.mark.parametrize("template", [
    "/api/question/{id}",
    "/api/contest/{id}",
    "/api/judge/status/{id}",
    "/api/user/{id}",
])
@pytest.mark.parametrize("bad_id", ["0", "-1", "abc", "99999999999999999999"])
def test_invalid_identifier_boundaries_match_contract(api, contract, reader, template, bad_id):
    concrete = template.replace("{id}", bad_id)
    response = api.request("GET", concrete, token=reader)
    assert response.status_code == 400
    validate(contract[template]["GET"].Case(path_parameters={"id": bad_id}), response)


def validate(case, response):
    case.validate_response(response, checks=[status_code_conformance, content_type_conformance,
                                             response_schema_conformance])
