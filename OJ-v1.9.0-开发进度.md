# OJ v1.9.0 开发进度

截至 2026-11-25。开发状态和验证证据分列，汇总按条目计数。

## 进度总览

| 分表 | 已实现 | 部分完成 | 未开发 | 后续范围 | 合计 |
| --- | --- | --- | --- | --- | --- |
| 后端 | 11 | 0 | 0 | 1 | 12 |
| 前端 | 10 | 0 | 0 | 0 | 10 |
| 数据库 | 5 | 0 | 2 | 0 | 7 |
| 共享组件与部署 | 5 | 3 | 0 | 1 | 9 |
| 总计 | 31 | 3 | 2 | 2 | 38 |

## 验收概况

- 本地验证通过   后端 29 项与 Checkstyle；前端 30 项单测、14 项浏览器夹具测试与构建；Runner 3 项单测；判题状态 11 项一致性校对。
- 专项验证   MySQL 8.4 验证队龄 SQL；打包 Gateway 在 Redis 不可达时，存活 200、就绪 503。
- 关键待办   接入部署探针并跑四进程真实联调；补监控和压测；实现数据清理与备份恢复。

## 状态说明

- 已实现   已有可用代码或配置，完整验收进度见各分表。
- 部分完成   已有基础实现，仍缺明确的交付环节。
- 未开发   当前范围内尚缺执行入口或实现。
- 后续范围   在项目设计中列为后续范围。

## 后端

| 编号 | 功能模块 | 组件 / 入口 | 开发状态 | 已交付或当前范围 | 验证证据 | 剩余工作 | 项目内参考路径 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| BE-01 | 用户与鉴权 | UserController、Sessions、RedisSessions | 已实现 | 注册登录注销、个人资料、管理员用户列表；分进程 JWT 和 Redis 会话 | 历史验证：四进程登录换发、注销和限流 | 补 Redis 中断、会话竞争及完整权限矩阵 | oj-backend/src/main/java/com/oj/user/UserController.java |
| BE-02 | API 网关 | GatewayController、RequestBoundary | 已实现 | 白名单转发、可信身份注入、请求体上限、错误响应 | 历史验证：四进程网关主链路使用可信夹具 | 真实 Nginx HTTPS 入口和完整鉴权联调 | oj-backend/src/main/java/com/oj/gateway/GatewayController.java |
| BE-03 | 服务发现 | ServiceDirectory、Nacos | 已实现 | 固定地址与 Nacos 注册、发现及刷新 | 固定地址有历史联调记录；Nacos 待验 | 验证真实 Nacos 注册、重启及上下游恢复 | oj-backend/src/main/java/com/oj/common/ServiceDirectory.java |
| BE-04 | 题库与发布 | QuestionController、QuestionService、CaseStore | 已实现 | 题目筛选、草稿、用例替换、版本发布与下架 | 历史 HTTP 冒烟和前端夹具覆盖部分路径 | 补并发写、历史快照及用例对象完整性验证 | oj-backend/src/main/java/com/oj/question/QuestionService.java |
| BE-05 | 提交与幂等 | JudgeController、JudgeRepository | 已实现 | 202 / Location、字符串 ID、原键重放、固定题目版本和语言镜像 | 历史 HTTP 冒烟；后端测试覆盖背压时重放 | 补真实入口下的事务失败及并发边界 | oj-backend/src/main/java/com/oj/judge/JudgeController.java |
| BE-06 | 队列背压 | JudgeController、JudgeRepository、JudgeWorker | 已实现 | 可领取队龄 30 秒告警、60 秒拒绝；未终结 1,000 条触发拒绝 | 单测覆盖 59/60 秒、999/1,000 条；MySQL 8.4 验证队龄查询 | 压测并发受理、积压回落与告警采集 | oj-backend/src/main/java/com/oj/judge/JudgeController.java |
| BE-07 | 异步判题 | JudgeWorker、JudgeRepository | 已实现 | SQL Outbox 领取、执行租约、代次约束、重试与超时收敛 | 历史 SQL Outbox 冒烟；判定和沙箱响应有单测 | 补进程中断及过期执行者回写等集成场景 | oj-backend/src/main/java/com/oj/judge/JudgeWorker.java |
| BE-08 | 消息投递与恢复 | RabbitJudgeTransport、RabbitMQ | 已实现 | 发布确认、不可路由处理、消费确认、死信队列、有限补投 | 历史同进程真实 MQ 冒烟；部分故障与分进程对账有记录 | 补分进程完整链路与发布、领取、确认中断回归 | oj-backend/src/main/java/com/oj/judge/RabbitJudgeTransport.java |
| BE-09 | 判定与统计 | JudgingRules、Judgement、QuestionService | 已实现 | 标准答案比对、判定状态、通过数、终态事件和统计对账 | 判定规则与对账单测；历史分进程统计对账 | 补全部状态、重复投递与统计计数矩阵 | oj-backend/src/main/java/com/oj/judge/JudgingRules.java |
| BE-10 | 提交查询与多语言目录 | JudgeController、SandboxClient | 已实现 | 状态、详情、个人记录、管理员全站记录和启用语言查询 | 历史主链路；浏览器夹具覆盖列表及语言目录异常 | 真实环境验证权限、停用、镜像切换和分页 | oj-backend/src/main/java/com/oj/judge/JudgeController.java |
| BE-11 | 应用健康检查 | HealthController、RequestBoundary | 已实现 | 回环存活和就绪探针；Judge API 与 Worker 分开报告 | 4 项测试；打包 Gateway 在 Redis 不可达时实测 200/503 | 接入部署探针，验证分进程真实依赖波动 | oj-backend/src/main/java/com/oj/common/HealthController.java |
| BE-12 | 扩展判题与赛事 | SPJ、比赛与榜单、SSE/WebSocket | 后续范围 | 设计列入后续；当前交付标准判题和 HTTP 轮询 | 范围文档 | 待需求确认后排期 | docs/软件测试需求分析.md |

## 前端

| 编号 | 功能模块 | 组件 / 入口 | 开发状态 | 已交付或当前范围 | 验证证据 | 剩余工作 | 项目内参考路径 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| FE-01 | 应用框架与会话 | Vue 3、Vite、Pinia、Vue Router、Naive UI | 已实现 | 路由与权限守卫、内存会话、登录恢复和退出 | 会话及路由单测；浏览器夹具 | 真实 Gateway 下验证会话过期、换发和撤销 | frontend/src/router/index.ts |
| FE-02 | 账号与用户管理 | 注册、登录、资料、公开资料、用户列表 | 已实现 | 普通用户页面与管理员用户列表 | 浏览器夹具覆盖资料修改、分页及管理路由拒绝 | 补真实后端的角色矩阵联调 | frontend/src/pages/ProfilePage.vue |
| FE-03 | 题库浏览 | QuestionListPage、QuestionDetailPage、QuestionContent | 已实现 | 搜索筛选、详情、Markdown 渲染和语言目录 | 浏览器夹具覆盖题库搜索和题目路由 | 验证真实题目数据、静态资源与安全渲染 | frontend/src/pages/QuestionDetailPage.vue |
| FE-04 | 编辑器 | Monaco、CodeEditor、SourceEditor | 已实现 | 五语言语法、分语言草稿、异步加载和降级文本框 | 浏览器夹具验证 Monaco 延迟加载与语言停用时草稿保留 | 真实入口验证 worker 加载和多语言提交 | frontend/src/components/CodeEditor.vue |
| FE-05 | 提交与重试 | useSubmitCode | 已实现 | 源码校验、提交意图快照、幂等重试和 202 跳转 | 单测及浏览器夹具验证原键重试 | 补真实网络故障、429/503 及重试联调 | frontend/src/composables/useSubmitCode.ts |
| FE-06 | 结果与轮询 | useSubmissionPolling、JudgeResultPanel | 已实现 | 退避轮询、自动停止、手动刷新和资源指标展示 | 轮询单测；浏览器夹具覆盖终态和 401 | 验证真实后端状态流及资源空值和零值 | frontend/src/composables/useSubmissionPolling.ts |
| FE-07 | 提交记录 | SubmissionListPage、SubmissionTable | 已实现 | 个人和管理员列表、筛选、深链接和详情跳转 | 浏览器夹具覆盖全站列表及权限 | 真实数据验证稳定分页和详情权限 | frontend/src/pages/SubmissionListPage.vue |
| FE-08 | 管理员题库 | AdminQuestionListPage、AdminQuestionDraftPage | 已实现 | 题面与用例维护、版本冲突处理、发布和下架 | 浏览器夹具覆盖版本冲突及发布下架 | 补真实后台的超时回读和版本并发 | frontend/src/pages/admin/AdminQuestionDraftPage.vue |
| FE-09 | 客户端与页面恢复 | OpenAPI 生成、响应校验、PageErrorBoundary | 已实现 | 类型生成、响应和状态校验、页面加载故障恢复 | 单测及浏览器夹具覆盖页面恢复 | 真实代理返回与版本切换验证 | frontend/src/api/client.ts |
| FE-10 | 前端构建与测试 | ESLint、Prettier、Vitest、Playwright、GitHub Actions | 已实现 | CI 脚本覆盖生成、类型、格式、构建及 Chromium 测试 | 本地 30 项单测和 14 项夹具浏览器测试通过；构建通过 | 真实浏览器经 Nginx 和 Gateway 的端到端验收 | .github/workflows/frontend.yml |

## 数据库

| 编号 | 功能模块 | 组件 / 入口 | 开发状态 | 已交付或当前范围 | 验证证据 | 剩余工作 | 项目内参考路径 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| DB-01 | User 库 | MySQL、Flyway V1 | 已实现 | 账号、密码摘要、角色及基础约束 | 历史空库迁移和 HTTP 冒烟 | 完整目标环境 migrate / validate | oj-user-service/src/main/resources/db/migration/V1__create_user.sql |
| DB-02 | Question 库 | MySQL、Flyway V1–V5 | 已实现 | 题目、草稿、发布快照、统计去重和内存范围约束 | 历史空库、部分升级与发布并发验证 | 验证历史超界数据及拒绝迁移分支 | oj-question-service/src/main/resources/db/migration/V5__enforce_revision_memory_bounds.sql |
| DB-03 | Judge 库 | MySQL、Flyway V1–V4 | 已实现 | 提交、Outbox、租约、幂等键、终态唯一性和语言目录 | 历史 V3→V4 保留 Java 提交；本地 MySQL 队龄查询验证 | 完整迁移链、并发边界及异常历史数据验证 | oj-judge-service/src/main/resources/db/migration/V4__create_judge_language.sql |
| DB-04 | 数据库初始化与授权 | Compose、Flyway、三库应用账户 | 已实现 | 初始化数据库、分库连接、表级授权；迁移与运行账号分离 | 历史原生 MySQL 迁移及应用账号冒烟 | 补 Compose 空库启动、最小权限和恢复验证 | deploy/README.md |
| DB-05 | 语言配置 | judge_language、配置脚本 | 已实现 | 按语言启停、工具链版本和摘要更新；历史提交保留旧值 | 历史五语言、停用和镜像滚动切换有记录 | 目标节点的镜像配置和受理并发验证 | scripts/configure-judge-language.py |
| DB-06 | 保留与清理 | 提交、Outbox、统计去重、用例对象 | 未开发 | 已有保留期相关索引和设计规则；缺清理执行入口 | 静态核对 | 实现保留期和按引用顺序清理，再验证重放与恢复 | 在线判题系统（OJ）-架构设计框架.md |
| DB-07 | 备份与恢复 | MySQL 全量、binlog、用例文件 | 未开发 | 缺仓库级备份及恢复执行流程 | 设计要求已有；未见恢复演练证据 | 编制可执行备份恢复流程并做演练 | docs/软件测试需求分析.md |

## 共享组件与部署

| 编号 | 功能模块 | 组件 / 入口 | 开发状态 | 已交付或当前范围 | 验证证据 | 剩余工作 | 项目内参考路径 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| SH-01 | 执行沙箱 | Linux Runner、Docker、可信启动器 | 已实现 | 五语言运行、限时与资源约束、计量及清理 | 历史 Linux cgroup v2 五语言联调；本地 Runner 3 项单测 | 在目标节点补完整场景矩阵与隔离、回收证据 | oj-code-sandbox/runner.py |
| SH-02 | 耗时与内存计量 | launcher.c、metering.py、cgroup v2 | 已实现 | 单调时钟与峰值内存；公开指标按批次汇总 | 历史验证短时子进程、并行用例、五语言资源指标 | 对照独立计时及目标节点缺测、终止、最大预算验证 | oj-code-sandbox/metering.py |
| SH-03 | 接口与事件契约 | OpenAPI、JSON Schema、跨层校对脚本 | 已实现 | 核心 API、管理员与沙箱、判题事件和状态约束 | 本地 11 种状态与 SQL、Java、文档一致性通过 | 补真实 HTTP 和 MQ 事件样例的自动校验 | contracts |
| SH-04 | 反向代理与静态托管 | Nginx、Vite dist | 已实现 | API 转发、SPA 深链接、静态资产缓存和 404 配置 | 前端构建本地通过；端到端使用 Vite 预览与夹具 | 在真实 HTTPS 入口验证路由、响应头及 worker | deploy/frontend.nginx.conf |
| SH-05 | 分进程部署 | Docker Compose、Redis、RabbitMQ、四角色 | 已实现 | Compose 配置与启动入口；Gateway、User、Question、Judge | 历史分进程和不同中间件组合局部验证 | 完整 Compose 启停、探针接入及真实 MQ 恢复 | deploy/compose.backend.yml |
| SH-06 | 后端持续集成 | Maven Wrapper、Checkstyle、GitHub Actions | 部分完成 | 已配置后端 verify、状态一致性脚本、Runner 单测 | 本地 29 项后端测试和 Checkstyle 通过；工作流未见实跑记录 | 触发 GitHub Actions；接入真实中间件与故障回归 | .github/workflows/backend.yml |
| SH-07 | 监控与链路追踪 | 请求 traceId、队龄日志、集中指标与告警 | 部分完成 | 已有单请求 traceId、部分日志、队龄告警和健康探针 | 本地健康及背压验证；未见集中指标/告警验收 | 补跨服务与 MQ 跟踪、指标、面板及集中告警 | oj-backend/src/main/java/com/oj/common/RequestBoundary.java |
| SH-08 | 容量与恢复压测 | 受理 P99、排队/执行 P95、积压回落 | 部分完成 | 已有背压阈值和设计验收口径，缺正式压测入口及报告 | 本地边界测试；生产阈值尚未实测校准 | 按目标拓扑执行 20 QPS 短时突发和容量报告 | docs/软件测试需求分析.md |
| SH-09 | 存储扩展与高可用 | 共享用例存储、多实例部署 | 后续范围 | 当前用例使用 Question 本地持久卷；设计列为后续 | 范围文档和本地存储实现 | 待目标可用性、RTO/RPO 和存储方案确认 | 在线判题系统（OJ）-架构设计框架.md |
