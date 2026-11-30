# OJ 接口回归与契约测试

测试通过 HTTP 访问本地 OJ，通过 MySQL 只读账号对账。练题和竞赛用例创建合成账号、题目与竞赛。测试结束后数据保留在独立验收库中，可通过提交 ID 复核。登录信息通过环境变量提供，Allure 附件记录状态码、耗时、可用的追踪编号和对账结果。

## 准备

1. 按[部署说明](../../deploy/README.md)准备独立验收数据库，应用 Judge V5 迁移及运行账户授权。
2. 启动本地后端，使用 `OJ_SANDBOX_FIXTURES=true` 和 `python3 scripts/configure-judge-language.py java --trusted-fixtures` 启用 Java 固定判题夹具。
3. 准备验收管理员。为 MySQL 对账账号授予四张表的 `SELECT` 权限：`oj_judge.question_submit`、`oj_judge.outbox`、`oj_question.question`、`oj_question.question_stat_applied`。
4. 在 Python 3.13 虚拟环境安装依赖。生成 HTML 报告还需 Java 和 Allure CLI。

| 环境变量 | 用途 |
| --- | --- |
| `OJ_QA_URL` | 本地 HTTP origin，例如 `http://127.0.0.1:8100` |
| `OJ_QA_ADMIN_ACCOUNT` / `OJ_QA_ADMIN_PASSWORD` | 验收管理员凭据 |
| `OJ_QA_DB_HOST` / `OJ_QA_DB_PORT` | MySQL 地址，默认 `127.0.0.1:3306` |
| `OJ_QA_DB_USER` / `OJ_QA_DB_PASSWORD` | MySQL 对账账号凭据 |

从仓库根目录运行：

```sh
python -m pip install -r tests/api/requirements.txt
python -m pytest tests/api --alluredir reports/qa/allure-results --clean-alluredir
allure generate reports/qa/allure-results --clean --single-file -o reports/qa/allure-report
```

打开 `reports/qa/allure-report/index.html` 查看报告。仅验证契约时，可将 Pytest 路径改为 `tests/api/test_contract.py`。

集成工作流通过 `OJ_QA_REAL_SANDBOX=1` 改用真实 Python 程序和 Docker Runner。测试环境由 `bash scripts/run-real-e2e.sh` 创建。

## 用例覆盖

- **生成式契约测试**验证竞赛与题库两个只读列表。Hypothesis 对每个列表生成 20 组合法分页参数，Schemathesis 校验实际响应状态、内容类型与 OpenAPI 响应结构。测试同时核对记录数、ID 唯一性与分页元数据。
- **契约边界回归**对照 OpenAPI 与实际 HTTP 结果，检查最大页码及竞赛时间的小数精度。
- **练题对账**验证同一幂等键返回同一提交，MySQL 提交终态和 Outbox 事件一致，公开题库计数只增加一次。
- **竞赛对账**验证开赛到解榜的时间窗口、首次通过罚时、固定题目版本和封榜可见性。两笔不同幂等键的并发提交均判为 AC，榜单只计一次通过。竞赛提交产生判题投递事件，公开题库计数保持不变。

[已复现缺陷与修复记录](DEFECTS.md)

## Judge 状态机数据库回归

`bash scripts/run-real-e2e.sh` 在独立测试库迁移完成后、启动判题 Worker 前运行 `JudgeRepositoryMysqlTest`。它调用实际仓储并核对 MySQL 中的状态、判题代次、租约和 Outbox。测试事务回滚，之后再运行原有的 Pytest 和 Playwright。

数据库回归覆盖普通重试、容量退避、重试耗尽、排队截止时间、过期租约及旧结果回写，还有封榜前受理并在封榜后完成的提交。报告为 `reports/integration/judge-mysql.log` 和同目录的 Surefire XML。单测覆盖率门禁仍使用常规 Maven 验证的数据。
