# 在线判题系统（OJ）· 运行时架构图

> 基线：v1.9.0（Java 21 / Spring Boot 4.0.x / MySQL 8.4 / Vue 3）
> 生成日期：2026-11-24（按当前工作树重建，含注册/资料/用户列表/全站提交页面）
> 生成工具：Archify 3.3.0（native architecture，showcase）

## 文件

| 文件 | 用途 |
| --- | --- |
| `oj-runtime-architecture-v1.9.0.html` | 可交互架构图（明暗主题、缩放、节点点击、导出） |
| `oj-runtime-architecture-v1.9.0.png` | 2048×1215 静态预览（裁去页脚卡片） |

Archify 的原始产物与回执在 `.archify/architecture-oj-runtime-20261124-104054/`，本目录中的 HTML 是快照副本。

更细的**功能模块级交互架构图**（8 个可下钻页面：认证、题库发布、提交受理、判题调度、沙箱、前端、端到端时序）见 [modules/README.md](modules/README.md)，入口是 [modules/index.html](modules/index.html)。

## 图中表达的主链路

1. Vue 3 前端经 Nginx（`:8080`）反代到 Gateway（`:8100`）。
2. Gateway 校验 RS256 JWT 与 Redis 会话后，按 `/api/{service}/**` 转发到 User、Question、Judge。
3. Judge 在同事务内写入幂等提交与 Outbox 事件，再由 Worker 认领执行。
4. Worker 通过 HMAC 调用独立 Linux 节点上的 Sandbox Runner，Runner 以 Docker 启动一次性 Java 容器。
5. 判定结果按 `generation` 条件回写 `question_submit`，Question 消费统计事件。

## 代码依据

- 进程与路由：`oj-backend/src/main/java/com/oj/gateway/GatewayController.java`、
  `com/oj/common/ServiceDirectory.java`、`com/oj/user/UserController.java`、
  `com/oj/question/QuestionService.java`、`com/oj/judge/JudgeController.java`
- 异步判题：`com/oj/judge/RabbitJudgeTransport.java`（300ms Outbox 投递）、
  `JudgeRepository.java`（90s 租约与条件更新）、`JudgeWorker.java`
- 沙箱：`oj-code-sandbox/runner.py`（默认 `8190`、Docker socket、`--network none`、
  `--read-only`、`--cpus 1`、64–256 MiB）、`oj-code-sandbox/Dockerfile`
- 部署：`deploy/compose.backend.yml`（四个 `distributed,<role>` 进程、Redis、RabbitMQ）、
  `deploy/compose.database.yml`、`deploy/frontend.nginx.conf`
- 数据库：`oj-user-service/`、`oj-question-service/`、`oj-judge-service/` 下的 Flyway 迁移
- 前端：`frontend/src/router/index.ts`、`frontend/src/composables/useSubmissionPolling.ts`
  （30s 轮询截止）、`frontend/src/components/CodeEditor.vue`（Monaco）

## 证据说明

当前工作区没有 `.git` 元数据，Archify 无法把节点来源固定到 40 位提交号，因此最终 HTML
未内嵌源码来源链接。逐节点的 `sources`（文件、行号、标签）保留在
`.archify/architecture-oj-runtime-20261124-104054/candidate.with-sources.json`；
若后续初始化 Git 仓库，为该文件补上 `meta.repository.url` 与 40 位 `revision` 后重新
finalize，即可生成带来源面板的版本。

## 重新生成

在项目根目录执行（Windows 上需 Node.js 24+，Node 23 的 `lstat/fsstat` 设备号差异会导致
finalize 回执写入失败）：

```powershell
node C:\Users\19471\.agents\skills\archify\bin\archify.mjs finalize architecture `
  .archify/architecture-oj-runtime-20261124-104054/candidate.json `
  .archify/architecture-oj-runtime-20261124-104054/oj-runtime-architecture.html `
  --quality showcase --json
```
