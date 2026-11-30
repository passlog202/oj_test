import ipaddress
import json
import os
from pathlib import Path
import uuid
from urllib.parse import urlsplit

import allure
import pymysql
import pytest
import requests
import schemathesis


ROOT = Path(__file__).resolve().parents[2]


def required(name):
    value = os.environ.get(name)
    if not value:
        pytest.fail(f"请设置 {name} 后在独立测试环境运行", pytrace=False)
    return value


def loopback(host):
    if host == "localhost":
        return True
    try:
        return ipaddress.ip_address(host).is_loopback
    except ValueError:
        return False


class SessionToken(str):
    def __repr__(self):
        return "<redacted session token>"


class ApiClient:
    def __init__(self, origin):
        self.origin = origin
        self.session = requests.Session()
        self.session.trust_env = False

    def request(self, method, path, *, token=None, headers=None, **kwargs):
        request_headers = dict(headers or {})
        if token:
            request_headers["Authorization"] = f"Bearer {token}"
        with allure.step(f"{method} {path}"):
            response = self.session.request(
                method, self.origin + path, headers=request_headers,
                timeout=8, allow_redirects=False, **kwargs,
            )
            evidence = {"status": response.status_code, "elapsedMs": round(response.elapsed.total_seconds() * 1000)}
            for key in ("X-Trace-Id", "Location", "Cache-Control"):
                if key in response.headers:
                    evidence[key] = response.headers[key]
            allure.attach(json.dumps(evidence), "HTTP", allure.attachment_type.JSON)
            return response

    def data(self, method, path, *, status=200, **kwargs):
        response = self.request(method, path, **kwargs)
        assert response.status_code == status, f"{method} {path}: HTTP {response.status_code}, expected {status}"
        payload = response.json()
        assert payload["code"] == (0 if status < 400 else status * 100)
        return payload["data"]

    def login(self, account, password):
        data = self.data("POST", "/api/user/login", json={
            "userAccount": account, "userPassword": password,
        })
        return SessionToken(data["token"])


@pytest.fixture(scope="session")
def api():
    origin = required("OJ_QA_URL")
    url = urlsplit(origin)
    if (url.scheme != "http" or not loopback(url.hostname) or url.username or url.password
            or url.path not in ("", "/") or url.query or url.fragment):
        pytest.fail("OJ_QA_URL 必须是本地测试服务的 HTTP origin", pytrace=False)
    client = ApiClient(origin.rstrip("/"))
    yield client
    client.session.close()


@pytest.fixture(scope="session")
def contract():
    return schemathesis.openapi.from_path(ROOT / "contracts" / "oj-core.openapi.json")


@pytest.fixture(scope="session")
def admin(api):
    return api.login(required("OJ_QA_ADMIN_ACCOUNT"), required("OJ_QA_ADMIN_PASSWORD"))


@pytest.fixture
def new_reader(api):
    def register():
        account = "qa-" + uuid.uuid4().hex[:16]
        password = uuid.uuid4().hex
        api.data("POST", "/api/user/register", json={"userAccount": account, "userPassword": password})
        return api.login(account, password)

    return register


@pytest.fixture
def reader(new_reader):
    return new_reader()


@pytest.fixture
def published_question(api, admin):
    title = "QA echo " + uuid.uuid4().hex[:12]
    question = api.data("POST", "/api/question", token=admin, status=201, json={
        "title": title, "content": "Echo the input.", "tags": ["qa-fixture"], "difficulty": 0,
    })
    path = "/api/question/" + question["questionId"]
    api.data("PUT", path + "/draft/cases", token=admin, json={
        "expectedDraftVersion": 1, "timeLimitMs": 1000, "memoryLimitKiB": 65536,
        "cases": [{"input": "hello", "expectedOutput": "hello"}],
    })
    publication = api.data("POST", path + "/publish", token=admin, json={
        "expectedDraftVersion": 2, "expectedPublicationVersion": 0,
    })
    return question["questionId"], publication["publishedRevisionId"]


@pytest.fixture
def db():
    host = os.environ.get("OJ_QA_DB_HOST", "127.0.0.1")
    if not loopback(host):
        pytest.fail("MySQL 对账使用本地测试库", pytrace=False)
    connection = pymysql.connect(
        host=host, port=int(os.environ.get("OJ_QA_DB_PORT", "3306")),
        user=required("OJ_QA_DB_USER"), password=required("OJ_QA_DB_PASSWORD"),
        autocommit=True, connect_timeout=5, read_timeout=5,
    )

    def query(sql, *params):
        with connection.cursor() as cursor:
            cursor.execute(sql, params)
            return cursor.fetchall()

    try:
        yield query
    finally:
        connection.close()
