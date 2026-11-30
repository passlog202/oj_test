# 第一步：Pytest + Allure + MySQL 落库校验 + Schemathesis 契约 Fuzzing 实战教程

> **阶段目标**：摆脱纯手工点 Postman，搭建企业级分层接口自动化框架，实现 **“接口断言 + OpenAPI Schema 校验 + MySQL 三库数据一致性核对 + Allure 可视化报告”**，并用 **Schemathesis** 对现成 OpenAPI 契约做自动模糊测试，挖出一批真实缺陷。

---

## 一、推荐目录结构（在仓库新建 `tests/api_automation/`）

```text
tests/api_automation/
├── pyproject.toml              # 依赖管理（pytest、requests、pymysql、allure-pytest、schemathesis、jsonschema）
├── pytest.ini                  # pytest 默认参数、marker（smoke/regression/contest/security）
├── conftest.py                 # 全局 Fixture：配置加载、管理员/普通用户会话、MySQL 只读连接、测试后清理
├── config/
│   └── settings.py             # 读取环境变量：OJ_BASE_URL、OJ_ADMIN_ACCOUNT、OJ_DB_HOST 等
├── clients/
│   ├── http_client.py          # 统一 requests.Session 封装（自动记录请求/响应到 Allure 附件）
│   ├── auth_api.py             # /api/user/* 接口封装
│   ├── question_api.py         # /api/question/* 接口封装
│   ├── judge_api.py            # /api/judge/* 接口封装（含轮询直到终态方法）
│   └── contest_api.py          # /api/contest/* 竞赛接口封装（接入模块 0 后启用）
├── utils/
│   ├── db_verifier.py          # PyMySQL 直连校验 oj_user / oj_question / oj_judge
│   └── schema_validator.py     # 基于 contracts/oj-core.openapi.json 校验响应结构
├── data/
│   ├── auth_boundary.yaml      # 密码 Unicode 码点与 UTF-8 字节边界测试数据
│   └── contest_scoring.yaml    # 竞赛 ICPC 计分与罚时数据驱动表
└── cases/
    ├── test_auth_and_rbac.py   # 注册登录、令牌换发、越权校验
    ├── test_question_publish.py# 草稿、版本乐观锁 409、发布、下架
    ├── test_judge_e2e_db.py    # 提交幂等、异步判题、MySQL 三表一致性核对
    └── test_contest_ranking.py # 竞赛时间边界、罚时、封榜隔离与解榜一致性
```

---

## 二、环境搭建（10 分钟）

```bash
mkdir -p tests/api_automation && cd tests/api_automation
python3 -m venv .venv
source .venv/bin/activate   # Windows PowerShell: .venv\Scripts\Activate.ps1

pip install pytest requests pyyaml pymysql jsonschema allure-pytest schemathesis
```

> **Allure CLI 安装**：Linux/macOS 可通过 `brew install allure` 或从 GitHub Releases 下载解压到 `PATH`；Windows 可通过 `scoop install allure`。

---

## 三、核心模块编写教程

### 1. 统一 HTTP 客户端（自动把请求/响应挂进 Allure 报告）

创建 `clients/http_client.py`：

```python
import json
import allure
import requests


class OjHttpClient:
    def __init__(self, base_url: str, token: str | None = None, timeout: float = 10.0):
        self.base_url = base_url.rstrip("/")
        self.session = requests.Session()
        self.timeout = timeout
        self.session.headers.update({"Accept": "application/json"})
        if token:
            self.set_token(token)

    def set_token(self, token: str):
        self.session.headers["Authorization"] = f"Bearer {token}"

    def request(self, method: str, path: str, **kwargs) -> requests.Response:
        url = f"{self.base_url}{path}"
        kwargs.setdefault("timeout", self.timeout)
        resp = self.session.request(method, url, **kwargs)

        # 自动将请求与脱敏响应附加到 Allure 报告，方便排查失败用例
        trace = {
            "method": method,
            "url": url,
            "status_code": resp.status_code,
            "elapsed_ms": round(resp.elapsed.total_seconds() * 1000, 2),
            "trace_id": resp.headers.get("X-Trace-Id"),
            "response_body": resp.text[:2000],
        }
        allure.attach(
            json.dumps(trace, ensure_ascii=False, indent=2),
            name=f"{method} {path} -> {resp.status_code}",
            attachment_type=allure.attachment_type.JSON,
        )
        return resp
```

### 2. MySQL 三表一致性校验器（面试核心加分点）

对照仓库真实的 Flyway 表结构（[`oj_judge.question_submit`](file:///data/workspace/ojcode-v1.9.0-20261124/ojcode-v1.9.0-20261124/oj-judge-service/src/main/resources/db/migration/V1__create_judge_tables.sql)、[`oj_judge.outbox`](file:///data/workspace/ojcode-v1.9.0-20261124/ojcode-v1.9.0-20261124/oj-judge-service/src/main/resources/db/migration/V1__create_judge_tables.sql)、[`oj_question.question_stat_applied`](file:///data/workspace/ojcode-v1.9.0-20261124/ojcode-v1.9.0-20261124/oj-question-service/src/main/resources/db/migration/V1__create_question_tables.sql)），创建 `utils/db_verifier.py`：

```python
import pymysql


class DbVerifier:
    def __init__(self, host: str, port: int, user: str, password: str):
        self.conn_args = dict(
            host=host, port=port, user=user, password=password,
            charset="utf8mb4", cursorclass=pymysql.cursors.DictCursor, autocommit=True,
        )

    def _query_one(self, database: str, sql: str, params: tuple):
        with pymysql.connect(database=database, **self.conn_args) as conn:
            with conn.cursor() as cur:
                cur.execute(sql, params)
                return cur.fetchone()

    def _query_all(self, database: str, sql: str, params: tuple):
        with pymysql.connect(database=database, **self.conn_args) as conn:
            with conn.cursor() as cur:
                cur.execute(sql, params)
                return cur.fetchall()

    def get_submit_row(self, submit_id: int) -> dict | None:
        return self._query_one(
            "oj_judge",
            "SELECT id, user_id, question_id, language, status, judge_info "
            "FROM question_submit WHERE id = %s",
            (submit_id,),
        )

    def get_outbox_events(self, submit_id: int) -> list[dict]:
        return self._query_all(
            "oj_judge",
            "SELECT id, event_type, status, generation, applied_at "
            "FROM outbox WHERE submit_id = %s ORDER BY id ASC",
            (submit_id,),
        )

    def get_stat_applied(self, submit_id: int) -> dict | None:
        return self._query_one(
            "oj_question",
            "SELECT submit_id, event_id, question_id, accepted "
            "FROM question_stat_applied WHERE submit_id = %s",
            (submit_id,),
        )

    def get_question_counters(self, question_id: int) -> dict | None:
        return self._query_one(
            "oj_question",
            "SELECT id, submit_num, accepted_num, publication_status "
            "FROM question WHERE id = %s",
            (question_id,),
        )
```

### 3. 编写带 DB 落库校验的异步判题用例（`cases/test_judge_e2e_db.py`）

```python
import time
import uuid
import allure
import pytest


@allure.feature("代码提交与异步判题")
@allure.story("幂等提交 + 终态一致 + MySQL 三表核对")
def test_submit_idempotency_and_db_reconciliation(user_client, published_question_id, db_verifier):
    idem_key = f"pytest-{uuid.uuid4()}"
    before = db_verifier.get_question_counters(published_question_id)
    payload = {
        "questionId": str(published_question_id),
        "language": "python",
        "code": "a, b = map(int, input().split())\nprint(a + b)\n",
    }

    with allure.step("1. 首次提交返回 202 与 submitId"):
        r1 = user_client.request(
            "POST", "/api/judge/submit",
            json=payload, headers={"Idempotency-Key": idem_key},
        )
        assert r1.status_code == 202
        submit_id = int(r1.json()["data"]["submitId"])

    with allure.step("2. 同 Idempotency-Key + 同载荷重放返回同一个 submitId"):
        r2 = user_client.request(
            "POST", "/api/judge/submit",
            json=payload, headers={"Idempotency-Key": idem_key},
        )
        assert r2.status_code == 202
        assert int(r2.json()["data"]["submitId"]) == submit_id

    with allure.step("3. 同 Idempotency-Key + 改载荷触发 409 冲突"):
        r3 = user_client.request(
            "POST", "/api/judge/submit",
            json={**payload, "code": "print(0)\n"},
            headers={"Idempotency-Key": idem_key},
        )
        assert r3.status_code == 409

    with allure.step("4. 轮询直到判题终态"):
        status = None
        for _ in range(30):
            sr = user_client.request("GET", f"/api/judge/status/{submit_id}")
            assert sr.status_code == 200
            status = sr.json()["data"]["status"]
            if status not in ("PENDING", "JUDGING"):
                break
            time.sleep(0.5)
        assert status == "ACCEPTED", f"期望 ACCEPTED，实际 {status}"

    with allure.step("5. 直连 MySQL 核对 question_submit / outbox / question_stat_applied 三表一致性"):
        row = db_verifier.get_submit_row(submit_id)
        assert row is not None and row["status"] == 2  # 终态 ACCEPTED
        events = db_verifier.get_outbox_events(submit_id)
        finished = [e for e in events if e["event_type"] == "JUDGE_FINISHED"]
        assert len(finished) == 1, f"终态事件应唯一，实际: {events}"

        # 等待统计对账消费完成（最多 5s）
        stat = None
        for _ in range(10):
            stat = db_verifier.get_stat_applied(submit_id)
            if stat is not None:
                break
            time.sleep(0.5)
        assert stat is not None and stat["accepted"] == 1

        after = db_verifier.get_question_counters(published_question_id)
        assert after["submit_num"] == before["submit_num"] + 1
        assert after["accepted_num"] == before["accepted_num"] + 1
```

### 4. YAML 数据驱动用例示例（`data/auth_boundary.yaml`）

```yaml
- id: "unicode_4_supplementary_chars"
  password: "😀😀😀😀"
  expected_http: 400
  note: "4个补充平面码点，UTF-16 长度为8但码点数<8，必须拒绝"
- id: "unicode_7_codepoints"
  password: "Pass12😀"
  expected_http: 400
  note: "7个码点，小于最小长度8"
- id: "unicode_8_codepoints"
  password: "Pass123😀"
  expected_http: 201
  note: "8个码点，合法下限"
- id: "utf8_72_bytes_exact"
  password: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
  expected_http: 201
  note: "bcrypt 72字节上限刚好合法"
- id: "utf8_73_bytes_overflow"
  password: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
  expected_http: 400
  note: "73字节超限，必须拒绝"
```

### 5. 竞赛模块数据驱动扩展（完成模块 0 后添加到 `cases/test_contest_ranking.py`）

- 用 `@pytest.mark.parametrize` 驱动 `CT-TIME-01 ~ 04`、`CT-SCORE-01 ~ 04`、`CT-FRZ-01 ~ 02`、`CT-UNFRZ-01 ~ 02`；
- 关键断言：**解榜后把公开接口 `/api/contest/{id}/leaderboard` 返回的每位选手 `(solved, penalty)` 与 `contest_rank_item` 数据库聚合结果逐字段比对**。

---

## 四、运行 Pytest 并生成 Allure 可视化报告

```bash
# 运行全部接口自动化测试并输出 allure 原始数据
pytest tests/api_automation/cases \
  --alluredir=tests/api_automation/reports/allure-results \
  -v

# 生成静态 HTML 报告（可归档或放进作品集截图）
allure generate tests/api_automation/reports/allure-results \
  -o tests/api_automation/reports/allure-html --clean

# 本地打开预览
allure open tests/api_automation/reports/allure-html
```

---

## 五、Schemathesis OpenAPI 契约 Fuzzing 实战（挖真实 Bug 利器）

项目已经有完整的 OpenAPI 契约 [`contracts/oj-core.openapi.json`](file:///data/workspace/ojcode-v1.9.0-20261124/ojcode-v1.9.0-20261124/contracts/oj-core.openapi.json)。

### 1. 先准备一个专用隔离库 + 获取测试 Token

> **警告**：Fuzzing 会向 `POST/PUT/DELETE` 接口发送大量畸形与随机合法数据，**必须在专用测试库执行**，切勿对着正式库运行！

```bash
# 1. 登录测试普通用户获取 Bearer Token
export OJ_TEST_TOKEN="<your_test_user_token>"
export OJ_ADMIN_TOKEN="<your_test_admin_token>"
```

### 2. 第一轮：只读与匿名接口 Fuzzing（快速验证无 500、无契约偏离）

```bash
schemathesis run contracts/oj-core.openapi.json \
  --url http://127.0.0.1:8100 \
  --checks all \
  --max-examples 50 \
  --header "Authorization: Bearer ${OJ_TEST_TOKEN}" \
  --include-method GET \
  --report tests/api_automation/reports/schemathesis-get-report.tgz
```

### 3. 第二轮：全量 23 个接口 + 负向测试（发现边界崩溃和契约不一致）

```bash
schemathesis run contracts/oj-core.openapi.json \
  --url http://127.0.0.1:8100 \
  --checks not_a_server_error,status_code_conformance,content_type_conformance,response_schema_conformance \
  --generation-mode all \
  --max-examples 30 \
  --header "Authorization: Bearer ${OJ_ADMIN_TOKEN}"
```

### 4. 重点观察并记录的 4 类高价值真实缺陷

每次 Schemathesis 报错后，按下面分类沉淀到 `docs/测试进阶实战教程/缺陷清单-Fuzzing.md`：

| 缺陷类型 | 排查重点 | 面试怎么讲 |
| --- | --- | --- |
| **HTTP 500 未捕获异常** | 路径参数传超大整数（超过 `Long.MAX_VALUE`）、空字节 `\u0000`、非法 UTF-8 或 `null` 字段触发 NPE/SQL 异常 | “通过契约 Fuzzing 发现 N 处异常未拦截返回 500，推动统一全局异常处理为 400” |
| **状态码违背契约** | 文档声明仅返回 `200/400/401`，实际返回 `405/415/500` | “建立接口契约一致性校验，消除了 N 处前后端文档与实现漂移” |
| **响应 Schema 偏离** | 某些错误分支缺少 `code`/`message` 或 `data` 字段类型不符（如 `id` 返回数字而非字符串导致 JS 精度丢失） | “重点拦住了大整数 ID 未按字符串返回导致的精度风险” |
| **未知字段放行** | `application.yml` 配置了 `fail-on-unknown-properties: true`，验证是否所有接口严格拒绝多余脏字段 | “验证反序列化严格模式，防止 Mass Assignment 风险” |

---

## 六、本阶段验收清单

- [ ] `tests/api_automation/` 分层框架可一键 `pytest` 跑通，至少覆盖鉴权、题库发布、幂等提交、三表 DB 核对（以及竞赛计分/封榜）。
- [ ] 生成了至少 1 份完整 **Allure HTML 报告**并保留截图（含 Step 详情与 JSON/SQL 附件）。
- [ ] 对 `contracts/oj-core.openapi.json` 完成至少 1 轮 Schemathesis Fuzzing，归档真实发现的缺陷清单（含复现 curl、响应码、修复前/后对比）。
