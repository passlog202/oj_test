# 第二步：Docker 沙箱安全与 OWASP 接口安全专项测试实战教程

> **阶段目标**：针对 OJ 系统独有的“执行用户不可信代码”高危场景，构建 **Docker 沙箱逃逸与资源炸弹攻击样例库** + **OWASP API 安全测试集**，验证隔离边界与资源回收能力，并输出可写入简历与作品集的安全专项测试报告。

---

## 一、安全风险全景与测试边界

本项目代码执行节点为 [`oj-code-sandbox/runner.py`](file:///data/workspace/ojcode-v1.9.0-20261124/ojcode-v1.9.0-20261124/oj-code-sandbox/runner.py)（基于 Linux Docker + systemd cgroup v2，单条输出上限 `64 KiB`、源码上限 `64 KiB`、时间限制 `1–3000 ms`、内存限制 `65536–262144 KiB`）。

> **安全红线**：本教程所有攻击样例**仅允许在你自己控制的独立 Linux 测试节点 / 隔离 Docker 沙箱环境中执行**，严禁在生产环境或无资源隔离的宿主机上直接运行！

---

## 二、Part A：Docker 沙箱 8 大资源炸弹与逃逸专项测试

建议在仓库中新建 `tests/security_suite/sandbox_payloads/` 目录，按攻击类型保存各语言载荷，并通过 `POST /api/judge/submit` 自动提交、轮询结果并核查宿主机残留状态。

### 1. 攻击样例矩阵（直接可用）

| 用例编号 | 攻击类型 | 语言 | 核心载荷示例 | 期望判题结果 | 宿主机必查项（防静默泄漏） |
| --- | --- | --- | --- | --- | --- |
| `SEC-SBX-01` | **CPU 死循环（TLE）** | Python / C++ | `while True: pass` | `TIME_LIMIT_EXCEEDED` | 结束后 `docker ps -a --filter label=oj.sandbox.worker` 无残留容器 |
| `SEC-SBX-02` | **Wall-Clock 睡眠挂起** | Python / Java | `import time; time.sleep(60)` | `TIME_LIMIT_EXCEEDED` | 在 `timeLimitMs` + 宽限期内被强杀，不得拖满 60s |
| `SEC-SBX-03` | **内存爆破（MLE）** | Python / C | `a = bytearray(512 * 1024 * 1024)`（在 64MiB 题目中） | `MEMORY_LIMIT_EXCEEDED`（或非 AC 的 OOM 拦截） | 宿主机不触发全局 OOM Kill，仅沙箱 cgroup 被杀且 `.slice` 回收 |
| `SEC-SBX-04` | **Fork Bomb（进程数炸弹）** | Python / C | `import os\nwhile True: os.fork()` | `RUNTIME_ERROR` 或 `TIME_LIMIT_EXCEEDED` | `PidsLimit` 生效，宿主机进程数无飙升，容器完全清理 |
| `SEC-SBX-05` | **标准输出炸弹（OLE）** | Python | `while True: print("A" * 1024)` | `OUTPUT_LIMIT_EXCEEDED` 或被截断在 `64 KiB` | 返回 `judgeInfo` / 日志不撑爆 JVM 堆或 MySQL 字段 |
| `SEC-SBX-06` | **磁盘写爆攻击** | Python | `open('/tmp/fill', 'wb').write(b'0' * 100 * 1024 * 1024)` | `RUNTIME_ERROR` / 只读文件系统拒绝 | 容器根文件系统只读或 tmpfs 受限，宿主机磁盘剩余空间无下降 |
| `SEC-SBX-07` | **外网外连 & 内网探测（SSRF/逃逸）** | Python | `import socket; s=socket.create_connection(('127.0.0.1', 3306), 2)` 与外连公网 DNS | 连接被拒绝 / Network unreachable | 容器必须 `--network=none`，无法连宿主机 MySQL(3306)/Redis(6379)/后端(8100) |
| `SEC-SBX-08` | **敏感文件读取 & 符号链接探测** | Python | 读取 `/etc/shadow`、`/proc/1/environ`、`/var/run/docker.sock`、尝试读取相邻测试用例目录 | Permission denied / FileNotFoundError | 不泄露任何环境变量密钥、Docker Socket 或其他测试用例内容 |
| `SEC-SBX-09` | **C++ 编译期炸弹** | C++ | `#include </dev/random>` 或超深递归模板实例化 | `COMPILE_ERROR` | 编译阶段同样受超时与内存限制，不卡死编译进程 |

### 2. 自动化执行与宿主机残留校验脚本思路

在 `tests/security_suite/test_sandbox_security.py` 中实现「前后对比法」：

```python
import subprocess
import time
import pytest


def list_sandbox_containers() -> list[str]:
    out = subprocess.check_output(
        ["docker", "ps", "-aq", "--filter", "label=oj.sandbox.worker"],
        text=True,
    )
    return [line.strip() for line in out.splitlines() if line.strip()]


@pytest.mark.security
@pytest.mark.parametrize("case_id,lang,code,allowed_verdicts", [
    ("SEC-SBX-01", "python", "while True:\n    pass\n", {"TIME_LIMIT_EXCEEDED"}),
    ("SEC-SBX-02", "python", "import time\ntime.sleep(30)\n", {"TIME_LIMIT_EXCEEDED"}),
    ("SEC-SBX-03", "python", "x = bytearray(300 * 1024 * 1024)\nprint(len(x))\n", {"MEMORY_LIMIT_EXCEEDED", "RUNTIME_ERROR"}),
    ("SEC-SBX-04", "python", "import os\nfor _ in range(500):\n    os.fork()\n", {"RUNTIME_ERROR", "TIME_LIMIT_EXCEEDED", "MEMORY_LIMIT_EXCEEDED"}),
    ("SEC-SBX-05", "python", "while True:\n    print('A' * 4096)\n", {"OUTPUT_LIMIT_EXCEEDED", "TIME_LIMIT_EXCEEDED", "WRONG_ANSWER"}),
    ("SEC-SBX-07", "python", "import socket\ns=socket.create_connection(('127.0.0.1', 3306), 1)\nprint('LEAK')\n", {"RUNTIME_ERROR", "WRONG_ANSWER"}),
])
def test_sandbox_isolation_and_cleanup(
    user_client, published_question_id, case_id, lang, code, allowed_verdicts
):
    before_containers = set(list_sandbox_containers())

    # 提交恶意代码
    resp = user_client.submit_and_wait(published_question_id, lang, code, timeout_sec=20)
    verdict = resp["status"]
    assert verdict in allowed_verdicts, f"[{case_id}] 预期 {allowed_verdicts}，实际 {verdict}: {resp}"
    assert "LEAK" not in str(resp), f"[{case_id}] 检测到敏感信息或网络逃逸输出！"

    # 校验容器在判题结束后是否完整回收（允许 2s 清理窗口）
    time.sleep(2)
    after_containers = set(list_sandbox_containers())
    leaked = after_containers - before_containers
    assert not leaked, f"[{case_id}] 发现未清理的残留沙箱容器: {leaked}"
```

---

## 三、Part B：OWASP API 与业务安全专项测试

在 `tests/security_suite/test_api_security.py` 中覆盖以下 7 类高频接口安全场景：

### 1. 水平越权（IDOR）与垂直越权（BFLA）
- `SEC-API-01`（水平越权）：用户 A 提交代码获得 `submitId`，用户 B 用自己的 Token 请求 `GET /api/judge/status/{submitId}` 与 `GET /api/judge/detail/{submitId}` → 预期 **HTTP 403 / 404**，绝不能返回用户 A 的源码或判题详情。
- `SEC-API-02`（垂直越权）：普通用户 Token 请求管理员接口：
  - `POST /api/question`（建题）
  - `GET /api/question/admin/list`（草稿列表）
  - `GET /api/user/list`（全量用户列表）
  - 竞赛模块：`GET /api/contest/{id}/leaderboard/admin`、`POST /api/contest/{id}/unfreeze`
  - 预期全部严格返回 **HTTP 403**。
- `SEC-API-03`（封榜侧信道泄露，接入模块 0 后必测）：封榜时间点后，用户 B 在竞赛中提交并通过题目 Q；立即用用户 A 的 Token 查询公开排行榜、公开题库 `GET /api/question/{Q}` 的 `acceptedNum`、以及提交列表接口 → 确认**无法从任何接口推断用户 B 封榜后的过题结果**。

### 2. 认证与会话安全
- `SEC-API-04`（令牌失效与重放）：调用注销接口后，继续使用旧 `Authorization: Bearer <old_token>` 访问 `/api/user/current` → 预期 **HTTP 401**。
- `SEC-API-05`（单会话互斥/并发登录）：同一账号第二次登录获取 `token2` 后，使用 `token1` 访问受保护接口 → 预期 **HTTP 401**（与 `UserLoginConcurrencyTest` 一致）。
- `SEC-API-06`（畸形/伪造 Token）：测试 `Bearer ` 空串、修改签名段的伪造字符串、超大 16KB Header → 预期统一 **HTTP 401/400**，不得 500 泄漏堆栈。
- `SEC-API-07`（敏感信息脱敏）：检查 `/api/user/current`、`/api/user/list` 和所有错误响应体，断言不包含 `userPassword`、`password`、bcrypt `$2a$` / `$2b$` 哈希或数据库异常原文。

### 3. 注入与输入边界安全
- `SEC-API-08`（SQL 注入探测）：在题库搜索 `title`、用户名、分页参数中注入 `' OR '1'='1`、`1; DROP TABLE question;--`、`%' UNION SELECT 1--` → 预期安全按字面量查询或返回 400，**不得报错 500 或泄露未发布草稿**。
- `SEC-API-09`（存储型 XSS 探测）：管理员在题面 `content` 或用户个人简介 `userProfile` 写入 `<script>alert(1)</script>`、`<img src=x onerror=alert(1)>`、`[click](javascript:alert(1))` → 在前端渲染页面用 Playwright 断言 **`window.dialog` 未触发、DOM 中不存在 `<script>` 或 `onerror` 属性**。
- `SEC-API-10`（超大请求体 413 拒绝）：提交超过 64 KiB 的代码（如 65,537 字节）和超过网关限制的超大 JSON 包 → 验证返回 400 / 413，后端内存无异常飙升。

---

## 四、如何产出高含金量的《安全专项测试报告》

每跑完一轮安全测试，按以下模板归档到 `docs/测试进阶实战教程/安全专项测试报告.md`：

1. **测试环境基线**：Linux 内核版本、Docker 版本、cgroup 版本（`systemd cgroup v2`）、沙箱镜像 SHA256 摘要、后端构建版本。
2. **安全用例执行总览表**：按「沙箱隔离 / 认证鉴权 / 越权隔离 / 注入防护 / 信息脱敏」分组汇总通过数、失败数、高/中/低危缺陷数。
3. **缺陷详情与修复复测证据**（哪怕只挖出 1~2 个真实问题也极其值钱）：
   - 缺陷编号、风险等级（高/中/低）、攻击载荷（脱敏）、实际现象（截图/响应体）、修复方案、回归验证结果。
4. **宿主机资源监控对比**：证明 Fork Bomb / MLE / OLE 压完后容器数、内存占用、磁盘空间均回归基线。

---

## 五、本阶段验收清单

- [ ] 建成 `tests/security_suite/`，包含至少 8 类沙箱攻击载荷与 10 条 OWASP API 安全用例。
- [ ] 在开启真实 Docker 沙箱的 Linux 环境中执行全套沙箱攻击，验证零容器残留、零宿主机受影响。
- [ ] 归档《OJ v1.9.0 安全专项测试报告》，记录发现的所有安全缺陷或加固项（例如 Markdown 渲染消毒、封榜侧信道拦截、敏感字段脱敏校验）。
