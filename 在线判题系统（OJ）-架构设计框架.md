# 在线判题系统（OJ）· 架构设计框架

> 版本 v1.9.0（沙箱物理规格与契约加固）　对应项目「在线判题系统（OJ）」
> 首版基线：Java 21 / Spring Boot 4.0.x / Spring Cloud 2025.1.x / Spring Cloud Alibaba 2025.1.x / MySQL 8.4 LTS / RabbitMQ 4.4.x / Vue 3。版本锁定与验收见第十八章。

## 〇、v1.9.0 设计基线与交付状态

| 项目 | 当前基线 |
| --- | --- |
| 服务边界 | Judge API 与 Worker 同属 Judge，并共享权威提交状态。Question 管理题目版本及统计，Sandbox 独立执行一次请求 |
| 题目发布 | 管理员修改草稿，发布时创建或复用不可变快照。草稿版本与发布版本分别控制并发；下架保留旧提交的固定版本 |
| 判题调度 | Outbox、执行租约及条件更新保证可恢复。确认沙箱未开始执行的 429 可按原代次退避，所有退避共享提交级 15 分钟排队截止 |
| 判题结果 | Java 标准判题整批执行，按首个失败用例定判并返回实际通过数。整批中止时丢弃部分结果，按系统故障处理 |
| 已交付的接口契约 | contracts/oj-publication-sandbox.openapi.yaml，使用 OpenAPI 3.1.1，包含 7 个管理员接口、统计回写和沙箱执行接口 |
| 已交付的数据库基线 | 数据源配置、本地 MySQL 部署、表级授权和版本化迁移。当前 User 为 V1、Question 为 V5、Judge 为 V4 |
| 已交付的后端实现 | oj-backend 支持同进程及 User、Question、Judge、Gateway 四进程启动，使用独立数据源、Redis/JWT 和固定地址或 Nacos。独立 Linux Docker Runner 提供 Java 沙箱执行入口 |
| 多语言判题 | 语言目录、固定镜像摘要与资源计量见第二十章；部署按语言启用 |
| 待实现与联调 | 前端与真实后端联调、分进程 RabbitMQ 主链路、Nacos、Docker Compose 启动、沙箱物理隔离及容量压测 |

## 一、设计目标与约束

**功能目标**

- 题库浏览与检索（标题、标签、难度、分页）
- 在线编码并提交，多语言判题，异步返回结果
- 判题详情可查（通过用例数、耗时、内存、失败原因）
- 管理端维护题目、测试用例、判题限制

**非功能目标**

| 维度 | 目标 | 落地手段 |
| --- | --- | --- |
| 安全 | 用户代码不可信，不影响宿主机与其他用户 | Docker 隔离 + 资源/网络限制 + 超时回收 |
| 性能 | 成功受理 P99 暂定 200ms，判题在异步 Worker 完成 | MQ 异步解耦、判题服务独立扩容 |
| 可扩展 | 新增语言、新增判题模式不改调用方 | 策略 + 工厂 + 模板方法 |
| 一致性 | 允许故障恢复重跑，每笔提交只提交一次终态 | 执行租约、代次与条件更新 |
| 可维护 | 模块边界清晰、接口契约可校验 | 多模块工程、OpenAPI 3.1.1、统一返回体 |

**设计原则**

1. 服务内高内聚，服务间低耦合；禁止跨服务直连数据库，只走 Feign 或 MQ。
2. 题目展示可使用缓存。发布指针、鉴权和判题终态按各自权威存储读取。
3. 一切耗时操作（判题）异步化，接口负责校验并持久化任务，投递器异步发送。
4. 提交提供幂等语义。失败重试推进执行代次，终态不可回退。

## 二、总体架构

本节及第三章记录首版拆分设计。当前进程、源码入口和部署拓扑见[运行时架构](docs/architecture/README.md)和[后端分进程部署](deploy/backend.md)。

```
┌──────────────────────────────────────────────────────────────┐
│  接入层   Vue 3 + TypeScript + Pinia + Monaco Editor          │
│                        │ HTTPS / JSON                        │
│                        ▼                                     │
│            Spring Cloud Gateway（8100）                      │
│            JWT 鉴权 · 白名单 · 跨域 · 路由 · 限流             │
└────────────────────────┬─────────────────────────────────────┘
                         │ lb://  按路径前缀转发
┌────────────────────────▼─────────────────────────────────────┐
│  业务服务层                                                   │
│  ┌────────────┐  ┌──────────────┐  ┌──────────────┐          │
│  │ 用户服务    │  │ 题目服务      │  │ 判题服务      │          │
│  │ 8101       │  │ 8102         │  │ 8103         │          │
│  │ 注册/登录   │  │ 题目/用例 CRUD│  │ 提交/调度/回写│          │
│  └─────┬──────┘  └──────┬───────┘  └───┬──────┬───┘          │
│        │ Feign          │ Feign        │      │ HTTP          │
│        └────────────────┴──────────────┘      ▼               │
│                                      ┌──────────────────┐    │
│                                      │ 代码沙箱服务 8104 │    │
│                                      │ Docker 隔离执行   │    │
│                                      └────────┬─────────┘    │
└───────────────────────────────────────────────┼──────────────┘
                                                │ docker-java
┌───────────────────────────────────────────────▼──────────────┐
│  基础设施层                                                   │
│  Nacos 8848（注册 + 配置）   RabbitMQ 5672（异步判题）         │
│  MySQL 3306（业务数据）      Redis 6379（token / 热点缓存）    │
│  Docker Engine（一次性判题容器：断网 / 限内存 / 限 CPU）       │
└──────────────────────────────────────────────────────────────┘
```

**分层职责**

| 层 | 组成 | 职责 | 不该做的事 |
| --- | --- | --- | --- |
| 接入层 | 前端 + Gateway | 路由、鉴权、跨域、统一入口、限流 | 不写业务逻辑、不直连数据库 |
| 业务层 | user / question / judge | 领域逻辑、事务边界、对外 API | 不直接执行用户代码（交给沙箱） |
| 支撑层 | common / model / client | 公共能力、数据契约、远程调用声明 | 不含业务实现 |
| 基础层 | Nacos / MQ / MySQL / Redis / Docker | 注册配置、异步、持久化、缓存、隔离执行 | — |

## 三、工程结构

项目代码规范与可执行风格配置见 AGENTS.md 和第 18.8 节。

```
oj-parent（pom，统一版本管理）
├── oj-common            统一返回体、异常体系、错误码、常量、枚举、AOP 注解、工具类
├── oj-model             跨服务契约 DTO 与公开枚举，持久化实体留在所属服务
├── oj-client            Feign 接口 + fallback，供服务间调用
├── oj-gateway           路由、全局过滤器、JWT 校验
├── oj-user-service      用户与权限
├── oj-question-service  题目与测试用例
├── oj-judge-service     提交记录、MQ 消费、判题调度、结果回写
└── oj-code-sandbox      代码沙箱（独立服务，也可内嵌为模块，见 4.2）
```

**模块依赖方向（单向，禁止回环）**

```
gateway ──► common
client  ──► model ──► common
service ──► client / model / common
judge   ──► code-sandbox（HTTP）
```

**服务内包结构（以判题服务为例）**

```
com.oj.judge
├── controller        对外 REST
├── service          应用用例（事务边界在这一层，按需定义接口）
├── mapper            MyBatis-Plus Mapper
├── consumer          MQ 监听器（只做幂等校验与分发）
├── judge
│   ├── strategy      JudgeStrategy 及实现
│   ├── factory       JudgeStrategyFactory
│   ├── template      AbstractJudgeTemplate
│   └── model         判题中间对象（用例结果、汇总结果）
├── sandbox           沙箱客户端（DockerCodeSandbox / RemoteCodeSandbox）
├── config            RabbitMQ、Redis、线程池、指标配置
└── aspect            权限、日志、限流切面
```

## 四、服务边界与依赖

### 4.1 服务职责矩阵

| 服务 | 核心职责 | 依赖 | 对外接口前缀 | 内部接口 |
| --- | --- | --- | --- | --- |
| gateway | 路由、JWT 校验、跨域、限流、访问日志 | Redis、Nacos | `/api/**` | — |
| user-service | 注册、登录、登出、用户信息、角色 | MySQL、Redis | `/user/**` | — |
| question-service | 题目 CRUD、用例版本、题目统计投影 | MySQL、Redis、RabbitMQ | `/question/**` | `/inner/question/**` |
| judge-service | 提交落库、MQ 投递与消费、判题编排、结果回写、提交记录查询 | MySQL、Redis、RabbitMQ、question-service、code-sandbox | `/judge/**` | — |
| code-sandbox | 编译执行用户代码、资源限制、结果采集 | Docker Engine | 不对外 | `/inner/sandbox/**` |

**依赖规则**

1. 同步调用方向为 Judge → Question 和 Judge → Sandbox。Question 消费判题终态事件，统计数据的唯一写入方为 Question；判题结果的唯一写入方为 Judge。
2. 服务间不共享数据库表；需要的数据通过 Feign 或冗余字段（如 `questionId` + `title` 快照）解决。
3. 用户身份由 Gateway 解析 JWT 后写入请求头（`X-User-Id`、`X-User-Role`），服务侧用拦截器放入 ThreadLocal，业务层不重复解析 token。
4. Judge API 与 Worker 分属同一业务服务，可按角色扩容。沙箱只执行单次请求，不持有提交状态，不访问业务库。
5. **内部接口只对服务开放**：统一挂在 `/inner/**` 下，Gateway 不配置该前缀路由，且服务监听地址绑定内网网卡（Docker 网络中不 publish 端口）。

### 4.2 沙箱：内嵌模块 vs 独立服务

| 方案 | 优点 | 缺点 | 适用 |
| --- | --- | --- | --- |
| A 内嵌为模块 | 少一次网络开销，部署简单 | 判题与沙箱资源耦合，扩容粒度粗 | 单机 Demo、面试演示 |
| B 独立服务（推荐） | 资源隔离清楚、可独立扩容、可换成远程沙箱 | 多一跳调用，需要超时与重试 | 生产形态、简历项目 |

推荐 B：`JudgeService` 只依赖 `CodeSandbox` 接口，实现可在 `DockerCodeSandbox`（本地）、`RemoteCodeSandbox`（HTTP 调沙箱服务）、`ExampleCodeSandbox`（本地进程，仅开发）之间切换。

### 4.3 服务间鉴权与内部接口隔离

- 网关清除外部请求自带的身份头与内部凭据头，再注入经校验的用户身份。业务服务验证网关专用凭据后才使用用户及角色头，并独立完成资源级授权。
- 内部调用使用按服务分发的凭据，接收端按调用方与接口授权。仅判题服务可访问沙箱。跨主机流量使用 TLS，凭据从受控配置注入。
- 公网只开放 HTTPS 入口。网关仅转发公开路径，业务与沙箱端口仅对相应私网调用方开放。

## 五、核心链路

### 5.1 登录与鉴权

1. 前端 `POST /api/user/login` → Gateway 白名单放行 → user-service 校验账号密码（BCrypt）。
2. 校验通过签发 JWT（`iss`、`aud`、`sub`、`jti`、`exp`，RS256，User 持有签名私钥，Gateway 使用公钥验签），同时写 Redis：`oj:user:token:{userId}`，TTL 与 JWT 到期时间一致，固定会话 30 分钟；同一用户重新登录会覆盖旧 token（单端登录）。
3. 后续请求携带 `Authorization: Bearer <token>`，Gateway 全局过滤器验签并校验 Redis 中会话 ID 是否匹配并读取角色（支持主动登出）。
4. 通过后向下游透传 `X-User-Id` / `X-User-Role`；管理接口再叠加 `@AuthCheck("admin")` 注解校验。网关清除外部同名头，下游先验证网关身份。登出按 jti 原子比较后删除当前会话，避免旧会话删除新会话。

### 5.2 代码提交与异步判题

```text
客户端 → Gateway → Judge API → MySQL〔提交 + 任务 outbox〕→ 返回 202
                              投递器 → RabbitMQ → 消费者 → 沙箱
                                               消费者 → MySQL〔终态 + 统计 outbox〕→ ACK
```

1. `POST /api/judge/submit` 携带 `Idempotency-Key`，最多 64 字节。先查当前用户的幂等键，再对新请求做容量校验。相同键与请求摘要返回原提交 ID，载荷不同返回 HTTP 409。并发以数据库唯一键仲裁，冲突后在新事务读取已落库请求。
2. 按 UTF-8 字节校验源码，最大 65,536 字节。题目服务从权威发布指针返回当前版本，调用预算初值 120ms（含连接与读取），提交入口不重试该调用。题目未发布返回 404，超时或不可用返回 503。提交固定 `revisionId` 和语言镜像摘要。题目更新只改变发布指针，排队任务继续使用已固定的版本。
3. 同一事务写入 PENDING 提交与首条 outbox，提交后返回 HTTP 202。消息包含 `eventId`、`submitId`、`generation`，源码、用例由服务读取。
4. 消费者领取当前代次租约后运行沙箱，持久化终态和相应统计事件后 ACK。恢复与重复投递规则见 5.4、8.4。

### 5.3 判题执行与结果归类

判题服务加载已固定的题目版本、判题规则和镜像摘要。沙箱接收源码、执行配置和用例输入，预期输出在判题服务内保留。一次调用先编译，再按版本清单顺序逐项运行，能归类为用户错误时继续执行后续用例。编译失败结束本次执行，基础设施故障或整单截止则中止并进入重试路径。首版以首个失败用例决定最终判定，全通过则为 ACCEPTED。通过数为实际通过的用例数。批量执行保留准确的通过数，并让预期输出只留在 Judge。编译成功后，只有整批结果完整且索引、顺序和数量均符合快照，Judge 才计算用户结论。整单超时或运行器故障时丢弃本次中间结果，包括此前已观察到的错误，走 8.4 的基础设施重试。

| 完成情况 | 用户可见口径 |
| --- | --- |
| 整批完成 | 按版本清单中第一个失败用例定判定。passedCount 为全批实际通过数，totalCount 等于发布快照的用例总数。 |
| 编译失败或编译资源超限 | passedCount 为 0，totalCount 为发布快照的用例总数，time 和 memory 为 null。 |
| 基础设施错误或排队到期 | 重试期间 judgeInfo 为 null；终态 SYSTEM_ERROR 的 passedCount、totalCount、time、memory 都为 null。 |

| 阶段或事件 | 最终结果 |
| --- | --- |
| 编译器报告用户源码错误 | COMPILE_ERROR |
| 编译器到达独立编译预算 | COMPILE_LIMIT_EXCEEDED |
| 运行达到单用例截止 | TIME_LIMIT_EXCEEDED |
| 运行有容器 OOM 证据 | MEMORY_LIMIT_EXCEEDED |
| 运行输出触及字节上限 | OUTPUT_LIMIT_EXCEEDED |
| 运行非零退出、无上述归因 | RUNTIME_ERROR |
| 运行正常退出且比对失败 | WRONG_ANSWER |
| 沙箱不可达、容器状态丢失、整单截止 | 按 8.4 重试，耗尽后 SYSTEM_ERROR |

沙箱以最先记录的终止原因归类，主动终止时先记录原因再发停止指令。以 Docker inspect 的 OOM 证据区分内存超限与其他终止，退出码不足以单独判定。编译阶段记录的 OOM 或输出限额也归为 COMPILE_LIMIT_EXCEEDED。单用例计时使用可信运行器的单调时钟。容器和输入已就绪后，在启动 Java 进程前记录起点，到进程结束或达到单用例截止为止。该时间包含 JVM 初始化，容器创建、启动和输入准备只计入整单预算。用例 timeout 与 `timeMs` 使用同一起点，公开 `time` 取全批最大值（毫秒）。可信计时不可用或容器准备耗尽整单预算时视为执行故障。未运行时为 null，未测峰值内存时 `memory` 为 null。容器内存超限需要可信 OOM 证据；仅出现 JVM 堆内存异常、且没有容器 OOM 证据时，按普通运行退出规则判定。见 [Docker 容器状态](https://docs.docker.com/reference/api/engine/version/v1.57/schemas/ContainerState/)。

编译产物卷按提交 ID 与代次隔离，运行容器只读挂载。标准比对规则随题目版本保存，明确 UTF-8、CRLF 转 LF、清除行尾空格和制表符、忽略单个末尾换行。其余空行保留。

### 5.4 失败与重试路径

| 故障 | 处理 |
| --- | --- |
| MQ 不可用、发布超时或不可路由 | 提交保持 PENDING，outbox 退避重投 |
| 编译错误、答案错误、单用例资源超限 | 保存业务终态并 ACK |
| 沙箱不可达、执行器故障、整单执行超限 | 按 8.4 推进下一代或写 SYSTEM_ERROR，事务提交后 ACK |
| 消费者宕机或结果回写失败 | 保留未确认消息，租约到期后由数据库巡检接管 |
| 无法解析的消息 | 拒绝并进入 DLQ，按数据库记录恢复合法事件 |
| 容量不足 | 新提交触发背压时返回 HTTP 503 和 Retry-After；已受理任务收到经验证的沙箱 429 时按 8.4 延迟调度 |

### 5.5 一致性保障（本地消息表 outbox）

表的字段、类型和持久化约束由 Judge 维护的 Flyway 迁移落实。提交状态及原因码的定义见 7.4。

| 字段 | 约束与用途 |
| --- | --- |
| id | 事件 ID，重发沿用 |
| event_type, submit_id, generation | 组合唯一，区分判题请求与统计事件 |
| payload | JSON 消息 |
| status, available_at, publish_attempts | READY / SENDING / SENT / CANCELED，记录退避时间和发布次数 |
| claim_token, claim_until | 发布领取令牌和租约 |
| recovery_count | 判题事件成功发布后的补发次数，初值 0 |
| sent_at, create_time, update_time | 诊断与补偿 |

发布器通过条件更新领取可执行的 READY 或已过期的 SENDING，且按 8.4 检查判题事件的提交代次与排队截止时间，小批提交领取事务后发送持久化消息。索引为 `(status, available_at, id)` 与 `(status, claim_until, id)`。按本次发布标识关联 Confirm 与 Return，收到 ACK 且未发生不可路由 Return 才标记 SENT。失败或超时按 5 秒、30 秒、5 分钟、最多 30 分钟退避。所有写回校验领取令牌，隔离迟到回调。见 [RabbitMQ 发布确认](https://www.rabbitmq.com/docs/confirms)。

确认后尚未写 SENT 就宕机会导致重发，由消费者去重。常规恢复依赖发布重试和 RabbitMQ 重投。已 SENT 且同代次已到 available_at 且仍 PENDING 5 分钟的判题事件按最老优先小批检查，只在队列无显著积压且观测有效时最多补发一次。补发在事务内校验提交状态、代次与截止时间，更新原事件并递增 `recovery_count`，继续沿用事件 ID。暂缓或耗尽补发后，排队到期由 8.4 收敛。最老待发送事件超过 10 分钟告警。需要同时修改提交和事件时先锁提交再锁事件；发送回调只更新领取令牌仍匹配的 SENDING 行。

### 5.6 前端轮询契约

- 提交返回状态查询 URL，约 1 秒后首查。每个页面只对当前提交保留一个状态请求，未终态时逐步退避到 2 秒、4 秒，之后维持 4 秒并加少量随机抖动。
- 页面切后台暂停，回前台且仍在查询时间窗时补查，切换提交则取消旧请求。30 秒后停止自动查询，保留提交 ID 与手动刷新入口。手动刷新只查询一次，仍遵守单在途与 Retry-After。
- 遇到 429 或 503 时遵循 Retry-After。遇到 401、403、404 或终态时停止自动查询。临时网络错误按退避重试。
- 状态响应仅返回提交 ID、状态与轻量判题信息，未出结果时 judgeInfo 为 null。本人或管理员授权后返回，使用 Cache-Control: no-store。

### 5.7 判题统计与对账

统计只计入产生用户判题结论的提交，以及其中的 ACCEPTED。判题终态事务写入 JUDGE_FINISHED，事件携带 eventId、submitId、questionId、accepted。统计消费事务以 `submit_id` 为唯一键写入 `question_stat_applied(submit_id, event_id, question_id, accepted, processed_at)`，再更新题目计数。重复记录身份和内容一致时 ACK，冲突内容告警并保留已落库版本。首版每笔提交仅对应一个统计结论。

对账任务在判题侧分页扫描已发送、applied_at 为空且 next_reconcile_at 到期的统计事件，通过内部批量接口查询题目侧已应用的提交 ID。应用确认后设置 applied_at，结束常规对账。只补发确认缺失的事件，限速并沿用事件 ID。查询失败暂缓补发，避免批量重复。保留可对账的 outbox 和去重记录，删除去重记录前先关闭对应历史事件的回放入口。以未应用事件数量及最老年龄作为告警指标。

### 5.8 提交至回写链路检查

```text
Client → Judge API → Judge DB [提交 + JUDGE_SUBMIT]
                       ↓
             Outbox → RabbitMQ → Worker → Question [固定版本]
                                       → Sandbox [一次执行]
                                       → Judge DB [终态 + JUDGE_FINISHED] → ACK
             Outbox → RabbitMQ → Question [去重记录 + 计数] → ACK
```

| 环节 | 持久化与确认边界 | 故障演练及预期 |
| --- | --- | --- |
| 提交 | 同事务写提交和 Outbox，提交后返回 202 | 事务前失败无记录；提交后连接断开，同键重试得到原 ID |
| 投递 | 发布租约标记投递，Confirm 与 Return 一起决定 SENT | 没绑定时不标 SENT；确认后进程退出允许重复发送 |
| 判题 | CAS 领取后在事务外调用依赖，所有操作受租约限制 | 领取后崩溃可恢复；旧代次回写影响 0 行；沙箱满载直接返回 |
| 回写 | 终态及统计 Outbox 同事务，提交后才 ACK | 回写后 ACK 丢失只确认重复消息，终态与统计记录保持一份 |
| 统计 | 题目库去重行与计数同事务 | 同提交并发投递只递增一次；丢失事件由对账补投 |

MQ 以 JSON 发送，`schemaVersion=1`。JUDGE_SUBMIT 包含 eventId、submitId、generation；JUDGE_FINISHED 另含 questionId、accepted。eventId 与业务 ID 用十进制字符串，generation 为 1 至 3，accepted 为布尔值。Outbox 重发保持 eventId 及载荷稳定。不支持的版本、缺失字段和无效标识进入对应死信队列，未知附加字段可忽略。

## 六、接口设计

### 6.1 通用约定

核心链路的对外接口以 6.4 为准，服务回调及判题依赖以 6.5–6.6 为准。6.2、6.3 中的 /user 与 /question 路径为服务映射，客户端访问时加 /api；6.4 为客户端路径，判题服务去掉 /api 后映射。/inner 仅供内部调用。用户和题库后台接口保留本章的范围定义。

- 线上的数据库标识统一序列化为正十进制字符串，最多 19 位且不超过有符号 BIGINT 最大值。Vue 和 TypeScript 保持字符串，避免大整数精度丢失。
- 判题详情和状态接口对非本人、非管理员返回 404，与不存在的提交使用同一响应。

- 统一返回：`{ "code": 0, "message": "ok", "data": {...} }`；`code=0` 成功，非 0 为错误码。
- HTTP 与业务码映射为 400/40000 参数错误、401/40100 未登录、403/40300 无权限、404/40400 资源不存在、409/40900 幂等键冲突、413/41300 请求体超限、429/42900 请求过频或内部容量不足、500/50000 系统错误、503/50300 服务繁忙或关键依赖不可用。
- 分页请求：`current`、`pageSize`（≤ 100）、`sortField`、`sortOrder`；响应 `{ records, total, current, pageSize }`。
- 鉴权：`Authorization: Bearer <token>`；管理接口需 `role=admin`。
- 时间使用带 UTC 时区标记的 RFC 3339 格式，接口展示时区 `Asia/Shanghai`（前端转换）。

### 6.2 用户服务

| 方法 | 路径 | 说明 | 权限 |
| --- | --- | --- | --- |
| POST | `/user/register` | 注册（账号唯一、密码 BCrypt） | 公开 |
| POST | `/user/login` | 登录，返回 token + 用户信息 | 公开 |
| POST | `/user/logout` | 登出，删除 Redis token | 登录 |
| GET | `/user/current` | 当前登录用户 | 登录 |
| GET | `/user/{id}` | 用户公开信息（脱敏） | 登录 |
| PUT | `/user/profile` | 修改昵称/头像 | 登录 |
| GET | `/user/list` | 用户分页（管理端） | admin |

账号使用 3–64 个 ASCII 字符，首位为字母或数字，其余允许字母、数字、点、下划线和连字符。登录与注册使用同一格式，服务端统一转小写。昵称为非空白文本，最多 100 个字符。

### 6.3 题目服务

| 方法 | 服务路径 | 说明 | 权限 |
| --- | --- | --- | --- |
| GET | `/question/list` | 分页和标题、标签、难度筛选，只读发布快照 | 登录 |
| GET | `/question/{id}` | 题面及其中的可见样例，返回发布版本的 timeLimitMs 与 memoryLimitKiB | 登录 |
| GET | `/question/admin/list` | 分页读取管理员题目及发布元数据 | admin |
| GET | `/question/admin/{id}/draft` | 查当前草稿与发布元数据 | admin |
| POST | `/question` | 创建题面草稿 | admin |
| PUT | `/question/{id}/draft` | 全量替换题面草稿 | admin |
| PUT | `/question/{id}/draft/cases` | 全量替换有序用例及限制 | admin |
| POST | `/question/{id}/publish` | 按指定版本发布或恢复上架 | admin |
| POST | `/question/{id}/offline` | 下架，保留历史发布版本 | admin |
| GET | `/inner/question/{id}/revisions/{revisionId}` | 获取固定版本用例元数据 | 判题服务 |
| GET | `/inner/question/{id}/published-revision` | 读取当前发布版本 ID | 判题服务 |
| GET | `/inner/question/{id}/revisions/{revisionId}/cases` | 批量读取固定版本用例 | 判题服务 |
| POST | `/inner/question/stat-applied/lookup` | 批量查询已应用统计 | 判题服务 |

#### 6.3.1 管理员草稿、发布与下架契约

机器可读契约见 contracts/oj-publication-sandbox.openapi.yaml，本节补充状态转换和事务规则。

公网路径为服务路径前加 `/api`。所有写请求使用 JSON。ID 为十进制字符串，draftVersion 为 1–2,147,483,647 的整数，publicationVersion 为 0–4,294,967,295 的整数。每次成功执行的发布或下架状态变更将 publicationVersion 增加 1，每次草稿内容或用例变更将 draftVersion 增加 1。任务固定的 revisionId 独立于这两个计数。

| 操作 | 请求字段 | 成功响应 |
| --- | --- | --- |
| 创建 | title、content、tags、difficulty | 201，Location 指向管理员草稿，返回 questionId、draftVersion=1、publicationVersion=0、publicationStatus=DRAFT、publishedRevisionId=null |
| 查草稿 | 路径 ID | 200，返回题面草稿、用例数量、限制和发布元数据。草稿读取携带 Cache-Control: no-store，请求 includeCases=true 时额外返回当前草稿的有序 cases，草稿尚未上传用例时返回空数组 |
| 更新题面 | expectedDraftVersion，以及 title、content、tags、difficulty | 200，返回新 draftVersion，发布指针保持原值 |
| 替换用例 | expectedDraftVersion、timeLimitMs、memoryLimitKiB、有序 cases | 200，返回新 draftVersion 和用例数量，原草稿用例集原子替换 |
| 发布 | expectedDraftVersion、expectedPublicationVersion | 200，返回 questionId、draftVersion、publicationVersion、publicationStatus=PUBLISHED、publishedRevisionId |
| 下架 | expectedPublicationVersion | 200，返回相同元数据结构，publicationStatus=OFFLINE，保留 publishedRevisionId |

题面 title 为 1–512 字符，必须包含非空白字符；content 为非空白 Markdown，上限 256 KiB。tags 为去重字符串数组，最多 20 个，单项 1–32 字符；difficulty 为 0、1 或 2。替换请求的 cases 为 1–16 项的数组，按顺序编号，每项要求 input 和 expectedOutput 为 UTF-8 文本；空字符串合法。单项输入和预期输出各最多 64 KiB，整批各最多 1 MiB，请求 JSON 限 16 MiB。timeLimitMs 为 1–3,000，memoryLimitKiB 为 65,536–262,144。发布前同时校验 6.5 和 8.4 的最坏执行预算。首版估算为 10,000 ms 编译预算 + 用例数 ×（timeLimitMs + 500 ms 容器启动余量）+ 1,000 ms 采集余量，总值不得超过 60,000 ms。启动与采集余量是压测初值。题面中的样例由管理员维护，隐藏用例仅通过管理员或内部接口读取。

先保存内容寻址对象并校验 SHA-256，再在数据库事务中校验 expectedDraftVersion 并替换草稿清单；失败保留当前草稿。发布在同一题目行锁内校验两个版本，复用或创建不可变快照，切换公开指针。公开题单和详情只读已发布快照及实时发布状态，首版发布相关读路径直接查库。旧提交的版本查询不受下架影响。

发布请求在当前指针已经指向目标草稿快照、状态已为 PUBLISHED 且 publicationVersion 等于请求值或请求值加 1 时，返回已有版本而不新增快照；回放前校验目标草稿版本对应的快照。下架回放在当前状态为 OFFLINE 且 publicationVersion 等于请求值或请求值加 1 时返回当前结果。其他版本不匹配返回 409，客户端重新获取管理员草稿；较旧的发布请求不能撤销后续下架。草稿写入超时后先读取版本及内容再决定是否重发。已下架题目可以按当前版本重新发布。

未登录返回 401，非管理员返回 403，题目不存在返回 404。参数或预算校验失败返回 400，请求体超限返回 413/41300；版本冲突返回 409/40900，草稿没有可发布用例或题目从未发布却请求下架也返回 409/40900，在 data.reasonCode 分别返回 `VERSION_CONFLICT`、`DRAFT_NOT_PUBLISHABLE`、`NEVER_PUBLISHED`。下游存储不可用返回 503。

发布请求示例

```json
{"expectedDraftVersion": 3, "expectedPublicationVersion": 0}
```

发布响应 data 示例

```json
{
  "questionId": "1001",
  "draftVersion": 3,
  "publicationVersion": 1,
  "publicationStatus": "PUBLISHED",
  "publishedRevisionId": "25"
}
```

### 6.4 判题服务

下表为 Java 基线接口。当前语言目录与提交契约见 20.2。

| 方法 | 路径 | 说明 | 权限 |
| --- | --- | --- | --- |
| POST | `/api/judge/submit` | 携带 Idempotency-Key，返回 HTTP 202 与 submitId | 登录 |
| GET | `/api/judge/status/{submitId}` | 轮询判题状态与结果 | 本人/管理员 |
| GET | `/api/judge/detail/{submitId}` | 判题详情（含错误信息） | 本人/管理员 |
| GET | `/api/judge/list` | 我的提交分页（按题目/状态筛选） | 登录 |
| GET | `/api/judge/list/all` | 全站提交（管理端） | admin |

**提交请求体**

```json
{ "questionId": "1001", "language": "java", "code": "public class Main { ... }" }
```

**请求约束** 使用 application/json。键为 1–64 个 ASCII 字符，允许字母、数字、点、下划线和连字符。code 必须为非空白字符串，限制为解析后 UTF-8 65,536 字节。摘要以固定字段顺序编码 questionId、language 和未经修剪或换行归一化的 code，字段使用长度前缀。语法错误的源码仍进入判题。未启用的语言返回 400。原提交记录仍存在时，同键同载荷返回原提交 ID，同键不同载荷返回 409。记录按保留规则实际删除后，同键请求按新提交校验并生成新 ID。达到保留期限与实际删除之间，原幂等语义继续有效。

**受理响应** 返回 HTTP 202，`Location: /api/judge/status/{submitId}`，响应 data 包含 `submitId`。同键同请求重放返回相同 ID 和 Location。客户端在请求超时或收到可重试错误时沿用原键，主动发起新提交时生成新键。状态查询返回 HTTP 200，即使任务仍在排队。提交接口可返回 400、401、404、409、429、503。429 与 503 返回整数秒 Retry-After。查询不存在或不可见提交返回 404。

**判题结果体（统一响应的 data）**

```json
{
  "submitId": "9527",
  "status": "ACCEPTED",
  "judgeInfo": {
    "message": "Accepted",
    "reasonCode": "ACCEPTED",
    "passedCount": 5,
    "totalCount": 5,
    "time": 120,
    "memory": null
  }
}
```

PENDING 和 JUDGING 的 judgeInfo 为 null。终态 judgeInfo 包含 reasonCode、message、passedCount、totalCount、time、memory。用户结论的 reasonCode 与 status 同名。系统错误用 QUEUE_TIMEOUT、RETRY_EXHAUSTED、REVISION_UNAVAILABLE 或 EXECUTION_CONFIG_ERROR。SYSTEM_ERROR 的计数与资源指标为 null，排队到期使用 QUEUE_TIMEOUT。详情在状态字段基础上增加 questionId、language 和 createdAt；用户提交列表按 `create_time DESC, id DESC` 稳定排序，可按 questionId、status 筛选。列表无源码与隐藏用例，全部提交列表须管理员授权。

### 6.5 沙箱服务

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| POST | `/inner/sandbox/execute` | 编译并执行：代码 + 语言 + 用例输入数组 |

```json
{
  "code": "public class Main { ... }",
  "language": "java",
  "submitId": "9527",
  "generation": 1,
  "executionBudgetMs": 60000,
  "imageDigest": "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
  "inputs": ["1 2\n", "3 4\n"],
  "timeLimitMs": 3000,
  "memoryLimitKiB": 262144
}
```

HTTP 200 的 `data.outcome` 只允许以下三种结构。所有正常响应回显 submitId 与 generation，Judge 校验后按当前租约处理。

| outcome | 必填字段 | 语义 |
| --- | --- | --- |
| COMPLETED | cases | 编译成功，返回每个输入的执行结果 |
| COMPILE_REJECTED | reason | SOURCE_ERROR 或 RESOURCE_LIMIT，按 5.3 归类 |
| EXECUTION_FAILED | reason | RUNNER_FAILURE 或 EXECUTION_DEADLINE，无 cases，交状态机处理 |

`inputs` 按固定版本清单顺序传递，数组为 1–16 项。请求 JSON 超出 8 MiB 返回 413。首版单用例输入、输出初始上限各 64 KiB，整批解码后输入及输出各 1 MiB。沙箱请求与响应的 JSON 体各限 8 MiB，按解压后大小校验。沙箱入口同时校验字段范围与题目发布预算，运行期超过单用例输出上限产生 OUTPUT_LIMIT；整批输出超过上限中止本次执行并返回 EXECUTION_FAILED。发布限制用例数 × 单用例输出上限，确保有效配置的批量响应可容纳全部用例结果。

沙箱入口认证及参数校验通过后尝试预留槽位，满载时返回 429、整数秒 Retry-After（1–60）和错误 data.reasonCode=SANDBOX_CAPACITY，并保证未创建容器、产物或启动执行。只有满足该契约的受信响应进入容量退避。网络超时、503 或不符合契约的 429 按执行故障处理，因 Judge 无法确认执行完全未开始。400/401/403 记录配置告警并按租约直接结束为 SYSTEM_ERROR。

响应按输入顺序排列用例结果。cases 每项包含从 0 开始的 index、terminationReason（EXITED、TIMEOUT、OOM、OUTPUT_LIMIT、INVALID_OUTPUT）、可空 exitCode、output、timeMs、可空 memoryKiB。只有 EXITED 且 exitCode 为 0 时比较 output；资源终止或输出无法解码为 UTF-8 时，output 为 null。INVALID_OUTPUT 归为 WRONG_ANSWER。编译结果按 5.3 归类，基础设施故障时交由状态机重试。沙箱为内部接口：网关不配置路由，且服务侧只接受判题服务凭据。请求同时包含镜像摘要，由沙箱验证该语言允许的镜像。时间单位毫秒，内存单位 KiB。题目发布与沙箱入口同时验证单用例输入、整批输入、整批响应上限。沙箱逐流计量输出字节并限制错误文本，回收及执行截止在沙箱侧完成。公开诊断不回显隐藏用例、预期输出或对应运行输出。

### 6.6 内部接口约定

| 调用 | 成功返回 | 错误语义 |
| --- | --- | --- |
| GET /inner/question/{id}/published-revision | 200，data 含 questionId、revisionId | 未发布或下架 404；依赖暂时不可用 503 |
| GET /inner/question/{id}/revisions/{revisionId} | 200，data 含两个 ID、规则、限制和有序用例清单 | 版本不属于题目或缺失 404；已受理任务对应版本缺失视为配置故障并告警 |
| GET /inner/question/{id}/revisions/{revisionId}/cases | 200，按清单顺序批量返回输入与预期输出 | 版本不匹配或对象缺失 404，存储暂不可用 503 |
| POST /inner/question/stat-applied/lookup | 接收最多 100 个 submitIds，200 返回 appliedSubmitIds 子集，空集合有效 | 参数错误 400；503 由对账任务延期处理 |

每个用例清单项包括序号、输入对象与预期输出对象的内部引用和 SHA-256。Judge 按版本一次读取整批用例，校验对象并将输入传给沙箱。发布与读取均限制输入和预期输出各 1 MiB（解码后），整批 JSON 上限 16 MiB；对象引用、预期输出及隐藏用例运行输出均不进入公网响应。


| 项 | 约定 |
| --- | --- |
| 路径 | 统一 `/inner/**`，网关显式拒绝该前缀 |
| 鉴权头 | `X-Internal-Token` 携带按调用方分配的凭据，接收方按接口授权，支持双值轮换 |
| 超时 | 查询类单次 2 秒，用例拉取单次 3 秒，执行链路采纳 8.4 的剩余预算 |
| 重试 | 仅幂等 GET 可在剩余预算内重试，最多 2 次。运行器 POST 由判题状态机调度下一代 |
| 降级 | Feign fallback 返回明确错误码（如 `50300` 依赖不可用），不吞异常 |
| 限流 | 内部接口按服务维度限流，防止单个消费者打满下游 |

## 七、数据模型

### 7.1 数据归属与关系

| Schema | 表 | 职责 |
| --- | --- | --- |
| oj_user | user | 账号、密码摘要、资料及角色 |
| oj_question | question、question_draft_case_set、question_revision、question_stat_applied | 题目草稿、用例草稿、发布版本与统计去重 |
| oj_judge | question_submit、outbox | 提交记录、执行租约、任务与统计事件 |

各库使用独立迁移账户和运行账户。应用账户仅有表级业务权限，发布版本及统计去重记录对 Question 应用只允许读取和插入。库内使用外键约束归属，跨库保存 ID 并通过接口或事件校验。Gateway 和 Sandbox 不连接上述数据库。

### 7.2 表结构与事务

| 表 | 字段与约束 |
| --- | --- |
| user | BIGINT 自增主键，最多 64 个 ASCII 字符的登录账号唯一。注册在服务层统一校验并转小写。账号软删除后继续保留唯一键。角色为 user 或 admin，使用 BCrypt 密码摘要 |
| question | 保存题面草稿、难度、JSON 标签、draft_version、publication_status 与 published_revision_id。Question V3 已定义 publication_version INT UNSIGNED NOT NULL DEFAULT 0。已有题目的发布状态与快照指针保持原值，版本计数从 0 开始。Question V4/V5 分别为草稿用例与发布快照增加 Java 内存范围 CHECK。统计要求 0 ≤ accepted_num ≤ submit_num。发布指针通过复合外键限定在当前题目 |
| question_draft_case_set | 每题最多一份待发布配置，包含有序用例清单、时间和内存限制。更新用例配置与递增 question.draft_version 在同一事务完成 |
| question_revision | 按题目递增 revision_no，冻结来源草稿版本、题面、难度、标签、用例清单、资源限制、比较规则、发布人及时间。应用只追加版本，不提供原地修改 |
| question_submit | 保存用户、题目、版本、语言、镜像 digest 与源码。源码使用 MEDIUMTEXT 并约束为 1–65,536 字节。幂等键用 VARBINARY(64)，摘要用 BINARY(32)。JUDGING 必须有完整租约，终态必须有 JSON 结果。非终态结果为空 |
| outbox | 按事件类型、提交和代次唯一；终态事件额外按提交唯一，防止跨代次重复写入。事件主键作为稳定 eventId，投递器序列化时补入。SENDING 必须有完整发布租约，SENT 必须有发送时间。统计事件保存 next_reconcile_at 与 applied_at |
| question_stat_applied | submit_id 主键，event_id 唯一。在题目服务事务中插入去重行并递增计数，提交后 ACK |

数据库使用 InnoDB、utf8mb4_0900_ai_ci 和 UTC DATETIME(3)。Flyway 版本化 SQL 是列类型、默认值、空值、索引及约束的执行依据。应用数据源使用 UTC 会话；本地 MySQL 同时设置服务端默认时区为 UTC。

**发布状态** 新题为 DRAFT，公开查询仅返回 PUBLISHED 的发布版本。管理员编辑已发布题目只修改草稿。发布锁定 question 行，校验客户端预期 draft_version 与已上传对象，创建不可变版本并在同一事务切换指针；同一草稿版本已发布时复用原发布版本，唯一索引防止重复快照。下架设为 OFFLINE，保留已发布版本供旧提交读取；发布 HTTP 字段与冲突行为见 6.3.1。统计仍按题目主键更新，下架不清空统计。

### 7.3 索引、对账与保留

- 题目列表以发布状态及创建时间索引为基础，列表对外从发布版本取题面信息，难度筛选使用发布版本的复合索引。验证草稿难度修改不改变公开列表。
- 提交提供按用户时间、用户题目时间、全站创建时间和题目状态检索。幂等由 user_id 与 idempotency_key 的唯一索引保证。租约到期、可执行任务和排队截止分别走独立复合索引。
- Outbox 提供发布就绪、发布租约和统计对账索引；统计去重表按 processed_at 和 submit_id 分批扫描保留期。投递成功后设置下次对账时间，确认到接收方已应用后写 applied_at 并清除下一次时间；确认缺失时限量重发，查询故障时延迟复查。
- 提交过保留期且不存在未确认事件后，先按保留策略清除关联 Outbox，再清提交。正常业务通过下架处理题目，通过软删除处理用户。发布版本和对象遵循第 18.2 节的引用保留要求。

### 7.4 状态与原因码

contracts/judge-status.schema.json 是判题状态、数据库编号和允许原因码的唯一定义。下表为文档快照。后续提交 OpenAPI 直接引用该 Schema，Java 枚举及数据库状态约束由 CI 与该定义校验。当前可运行 python scripts/check_judge_status.py，检查文档和 DDL 一致性。

| 值 | 状态 | 允许的 reasonCode | 含义 |
| --- | --- | --- | --- |
| 0 | PENDING | — | 待判题 |
| 1 | JUDGING | — | 判题中 |
| 2 | ACCEPTED | ACCEPTED | 通过 |
| 3 | WRONG_ANSWER | WRONG_ANSWER | 答案错误 |
| 4 | COMPILE_ERROR | COMPILE_ERROR | 编译错误 |
| 5 | RUNTIME_ERROR | RUNTIME_ERROR | 运行错误 |
| 6 | TIME_LIMIT_EXCEEDED | TIME_LIMIT_EXCEEDED | 超时 |
| 7 | MEMORY_LIMIT_EXCEEDED | MEMORY_LIMIT_EXCEEDED | 内存超限 |
| 8 | SYSTEM_ERROR | QUEUE_TIMEOUT / RETRY_EXHAUSTED / REVISION_UNAVAILABLE / EXECUTION_CONFIG_ERROR | 系统错误或排队截止 |
| 9 | OUTPUT_LIMIT_EXCEEDED | OUTPUT_LIMIT_EXCEEDED | 运行输出超限 |
| 10 | COMPILE_LIMIT_EXCEEDED | COMPILE_LIMIT_EXCEEDED | 编译时间或资源超限 |

## 八、关键类设计

### 8.1 判题策略（策略 + 工厂）

```java
public interface JudgeStrategy {
    JudgeResult judge(QuestionRevision revision, List<CaseExecutionResult> results);
}

@Component("defaultJudgeStrategy")
public class DefaultJudgeStrategy implements JudgeStrategy { ... }   // 全用例通过即通过

@Component
public class JudgeStrategyFactory {
    private final Map<String, JudgeStrategy> strategies;             // Spring 自动注入所有实现
    public JudgeStrategy getStrategy(String mode) { ... }            // default / acm / spj
}
```

### 8.2 沙箱抽象（依赖倒置）

```java
public interface CodeSandbox {
    ExecuteCodeResponse execute(ExecuteCodeRequest request);
}

// DockerCodeSandbox：docker-java 创建容器
// RemoteCodeSandbox：HTTP 调沙箱服务
// ExampleCodeSandbox：本地进程，仅开发环境
```

请求与响应字段统一使用 6.5 的内部接口模型。

### 8.3 MQ 消息与消费者

验证消息格式后按 8.4 领取任务。投递格式及版本以 5.8 为准。已终态、旧代次、已有有效租约的重复消息可 ACK。不存在的提交或超前代次进入 DLQ 并告警。尚未到 available_at 的消息可 ACK，由数据库巡检兜底。数据库暂时不可用时暂停消费，未确认消息随通道关闭重新入队。

### 8.4 状态机与执行租约

| 动作 | 前置条件 | 同一事务内写入 |
| --- | --- | --- |
| 领取 | 同代次、PENDING、已到 available_at 且排队截止未到 | JUDGING、生成 owner、设置租约截止时间 |
| 写结果 | 同代次、JUDGING、owner 匹配且租约有效 | 终态、结果、清空租约，必要时写统计 outbox |
| 容量退避 | 同代次持有有效租约，收到 6.5 定义的 429，重调度时间早于统一截止 | PENDING、同代次、更新 available_at、清空执行租约、重新激活同一 Outbox 事件 |
| 瞬时故障 | 持有有效租约，次数未尽且退避后仍可领取 | PENDING、代次递增、设置下一次 available_at、保留提交级截止、清空租约、插入下代 outbox |
| 巡检接管 | 同代次、JUDGING、owner 匹配且租约过期 | 复用上述重试写入 |
| 次数用尽 | 第 3 次可重试执行失败或该代租约到期 | SYSTEM_ERROR、清空租约 |
| 永久执行错误 | 同代次持有有效租约，版本缺失或执行配置无效 | SYSTEM_ERROR、清空租约，记录稳定原因 |
| 排队截止 | PENDING 已到截止，或有权推进状态的当前持租约者、巡检计算出下一次可领取时间已达截止 | SYSTEM_ERROR、QUEUE_TIMEOUT、清空租约并取消当前待投递事件 |

所有迁移使用条件更新与数据库时钟。租约初值 90 秒。准备阶段预算 10 秒，沙箱硬截止至多 60 秒，HTTP 调用总时限至多 65 秒，保留 10 秒回写余量。发送时按剩余租约重新计算短预算，确保 HTTP 截止与回写余量仍在租约内。整单预算覆盖编译、容器启动、用例运行及结果采集。编译默认 10 秒、每用例最多 3 秒，发布时预留容器启动和结果采集时间并校验整单预算。第 1、2 次可重试失败后分别退避 5 秒和 30 秒。Worker 有空闲槽位才领取任务，暂时饱和时暂停拉取；沙箱侧另限并发。确认的沙箱满载不消耗执行代次；超时与接管按执行故障计数。每笔提交第一次入库时固定 queue_deadline_at = 首次 available_at + 15 分钟。后续退避保留该值。它约束最后一次可领取时间，已合法领取且未过期的执行仍可按租约完成。若第 3 次执行故障，优先返回 RETRY_EXHAUSTED；其他重调度若跨过截止，返回 QUEUE_TIMEOUT。巡检每 5 秒限量扫描过期租约和已到期排队提交；条件领取失败后，通过已读状态判别可确认的重复消息，仍为已到期 PENDING 时由巡检落终态。发布中的消息即使在取消后到达，消费者也按终态或截止时间处理。晚到的旧执行者无法写回，每代容器和产物独立。

容量退避取数据库当前时间 + Retry-After + 0–250 ms 随机抖动。事务先锁提交并检验代次、owner、状态和租约，再锁唯一的 JUDGE_SUBMIT Outbox 行。调度行与 Outbox 的 available_at 设置为同一时间，Outbox 置 READY，清除发布领取信息与 sent_at，事件 ID 保持不变。事务失败不确认消息；事务成功后才 ACK。此路径不消耗丢失消息补发次数。旧消息在到期前可确认，到期后可尝试 CAS 领取；任何迟到发布回调都需匹配当前领取令牌。容量等待与实际运行失败分别计量。

## 九、中间件设计

### 9.1 Nacos

| 项 | 约定 |
| --- | --- |
| 命名空间 | `oj-dev`、`oj-prod` |
| 分组 | `DEFAULT_GROUP` |
| 共享配置 | `oj-common.yaml`，仅非敏感连接地址、日志级别等。通过 `spring.config.import` 显式加载 |
| 服务配置 | `oj-user-service.yaml` 等，按 `spring.application.name` 匹配 |
| 动态刷新 | 限流参数经范围校验后可刷新；数据库、消息拓扑、判题并发和安全配置通过发布变更 |

### 9.2 Gateway 路由

```yaml
spring:
  cloud:
    gateway:
      server:
        webflux:
          routes:
            - id: oj-user-service
              uri: lb://oj-user-service
              predicates: [ Path=/api/user/** ]
              filters: [ StripPrefix=1 ]
            - id: oj-question-service
              uri: lb://oj-question-service
              predicates: [ Path=/api/question/** ]
              filters: [ StripPrefix=1 ]
            - id: oj-judge-service
              uri: lb://oj-judge-service
              predicates: [ Path=/api/judge/** ]
              filters: [ StripPrefix=1 ]
```

> 注意：不配置 `/api/inner/**` 与 `/api/sandbox/**`；`AuthFilter` 对 `/api/inner/**` 直接返回 403，防止误配。

全局过滤器顺序：`TraceIdFilter`(最高) → `AuthFilter`（白名单：`/api/user/login`、`/api/user/register`）→ `RateLimitFilter` → 路由转发。

### 9.3 RabbitMQ 拓扑

```
producer ──► exchange: oj.direct (durable)
                    │ routing key: oj.judge.submit
                    ▼
             queue: oj.judge.queue (durable, x-dead-letter-exchange=oj.dlx)
                    │ 无法解析的消息
                    ▼
             exchange: oj.dlx ──► queue: oj.judge.dlq
```

| 参数 | 取值 |
| --- | --- |
| 交换机 | `oj.direct`，direct，durable |
| 队列 | `oj.judge.queue`，durable，x-dead-letter-exchange=`oj.dlx` |
| 路由键 | `oj.judge.submit` → 判题队列，`oj.judge.finished` → 题目统计队列，两条队列均持久化，各自配置死信路由；发布和消费的业务信封见 5.8 |
| 消费模式 | 手动 ACK，prefetch=2，`concurrency=2`（4 核机器可到 4） |
| 重试 | 瞬时执行故障由数据库推进代次。无效消息走死信 |
| 生产可靠 | publisher confirm + mandatory，失败留在 outbox 重试 |
| 堆积保护 | 以数据库未终结量和最老排队时长为主，MQ 深度用于诊断 |
| 长任务 | 整单上限 60 秒，包含编译、启动和运行。发布题目时校验最坏用例预算，整单超限按系统故障处理 |

### 9.4 Redis Key 规范

| Key | 类型 | TTL | 用途 |
| --- | --- | --- | --- |
| `oj:user:token:{userId}` | String(JSON) | 与 JWT 到期时间一致 | 保存 jti、role；单端登录、登出与会话校验 |
| `oj:question:detail:{id}` | String(JSON) | 30 min + 随机 0–5 min | 题目详情缓存 |
| `oj:limit:submit:{userId}:{yyyyMMdd}` | String(计数) | 到当日 24:00 | 提交频率限制 |

### 9.5 Docker 沙箱容器规格

| 配置 | 值 | 目的 |
| --- | --- | --- |
| 镜像 | 基于维护中的 Java 21 发行版构建首版 Java Runner 镜像，并记录完整镜像名与 digest | 固定编译与运行环境 |
| 内存 | 运行容器按 memoryLimitKiB × 1,024 字节设置 memory 与 memory-swap，两值相等；编译环境固定 256 MiB | 限制运行容器总内存并禁止额外 swap |
| CPU | `--cpus 1` | 防抢占宿主 |
| 进程数 | `--pids-limit 64` | 防 fork 炸弹 |
| 网络 | `--network none` | 禁止外联 |
| 文件系统 | 代码目录只读挂载，`--read-only` + tmpfs 供临时文件 | 防篡改宿主 |
| 用户与权限 | 非 root（镜像内指定 UID），`--cap-drop ALL`，`--security-opt no-new-privileges`，保留默认 seccomp | 降低执行权限 |
| 超时 | 编译 10 秒、单用例 3 秒、整单至多 60 秒 | 按 8.4 预算执行 |
| 生命周期 | 停止后采集终止证据，再显式删除容器与卷 | 节点侧并发受限，启动时及定时回收标记过的超期残留资源 |

用户可见的内存限制是运行容器总额，包含 JVM 堆、原生内存及运行器开销。首版 Java 容器允许 64–256 MiB；启动 Java 时显式将最大堆设为限制的 70% 并向下取整到 MiB，剩余内存供非堆开销。64 MiB 和堆比例是首版初值，须用固定镜像验收最小规格；容器资源上限仍以总额为准。Docker 资源配置见 [Docker 内存限制](https://docs.docker.com/engine/containers/resource_constraints/)。

### 9.6 可观测性

| 维度 | 落地方式 |
| --- | --- |
| 链路追踪 | Gateway 生成 `X-Trace-Id` → 各服务 MDC（日志 pattern 带 `%X{traceId}`）→ Feign 拦截器透传 → MQ 消息头携带 → 消费端取出放回 MDC；异步线程池需手动传递 |
| 关键日志 | 提交接收（submitId、userId、questionId、language、codeLength）、判题开始（排队时长）、判题结束（状态、沙箱耗时、总耗时）、异常（阶段 + 栈截断） |
| 核心指标 | 提交 QPS 与失败率、队列深度、判题 P50/P95、沙箱容器启动耗时、沙箱失败率、死信数量 |
| 慢 SQL | 以 Mapper ID 记录耗时，初始慢查询阈值 500ms；禁止记录完整参数、源码和凭据 |
| 告警阈值 | 最老排队 > 30 秒、最老待投递 > 10 分钟、死信增长、租约回收异常、沙箱不可用 |
| 健康检查 | 各服务暴露 `/actuator/health`（仅内网），供 Compose/K8s 探活 |

## 十、部署拓扑

| 组件 | 端口 | 说明 |
| --- | --- | --- |
| 前端 | 80 / 5173 | Nginx 静态托管或 Vite dev |
| Gateway | 8100 | 仅接受反向代理转发 |
| user-service | 8101 | 可多实例 |
| question-service | 8102 | 可多实例 |
| judge-service | 8103 | 无状态，按判题量扩容 |
| code-sandbox | 8104 | 需挂载 docker.sock |
| MySQL | 3306 | 单实例，逻辑分库 |
| Redis | 6379 | 单实例 |
| RabbitMQ | 5672 / 15672 | 管理台 15672 |
| Nacos | 8848 / 9848 / 8080 | 服务 HTTP 与客户端 gRPC 走内网，8080 控制台只开放给管理网 |

启动顺序：MySQL / Redis / RabbitMQ / Nacos → 业务服务 → Gateway → 前端；用 Docker Compose 编排，`depends_on` + 健康检查保证顺序。

**部署边界** 公网只开放 HTTPS，由反向代理托管静态站点并将 /api 转给网关。单机 Compose 用于可信样例。开放不可信提交时将沙箱工作节点独立部署，通过私网仅接受判题服务访问，使用独立 Docker Engine，执行区无业务数据库凭据或业务卷。

## 十一、演进路线

| 阶段 | 范围 | 产出 |
| --- | --- | --- |
| P0 骨架 | Java 标准判题、提交契约与 MySQL；本地任务执行器与模拟沙箱使用可信夹具 | 交付 202、Location 与状态查询，跑通提交与判题 |
| P1 沙箱 | 独立 Java Docker 沙箱、资源限制与结果分类 | 安全执行、超时回收 |
| P2 异步 | RabbitMQ、Outbox、租约接管与幂等 | 沿用 P0 的 202 与状态契约，加入故障恢复 |
| P3 拆分 | 用户/题目/判题服务 + Nacos/Feign/Gateway | 验收公网路径与服务映射、跨服务鉴权、统计对账 |
| P4 加固 | 限流、缓存、可观测（TraceId/日志/慢 SQL）、镜像准备和容量压测 | 生产可用性 |
| 多语言扩展 | Java、Python、C、C++、Go 与资源计量 | 语言配置、固定执行镜像、统一计量和前端选择。见第二十章 |

## 十二、风险与对策

| 风险 | 影响 | 对策 |
| --- | --- | --- |
| 恶意代码逃逸/耗尽资源 | 宿主机受影响 | 断网、只读、限内存/CPU/pids、非 root、超时 kill |
| 容器启动开销（待测） | 判题变慢 | 测量容器启动开销、镜像预拉取、编译与运行分离 |
| MQ 重复投递 | 重复判题、结果覆盖 | 状态 CAS + 唯一约束兜底 |
| 用例泄露 | 题目可被作弊 | 用例存文件、详情接口不返回、沙箱内挂载 |
| 大代码/大输出 | 消息与日志膨胀 | 源码 ≤ 65,536 字节、输出截断、单独字段存日志 |
| 判题服务堆积 | 队列延迟上升 | 消费者水平扩容、prefetch 调优、按语言分队列（可选） |
| 内部接口被绕过网关直调 | 用例泄露、越权 | 端口不 publish + `/inner/**` 网关拒绝 + 内部令牌 |
| 轮询风暴 | 网关与状态接口压力 | 逐步退避、仅一个在途请求、轻量响应 |
| outbox 多实例重复投递 | 消息重复 | 消费端 CAS 幂等兜底；发布租约与令牌隔离迟到回调 |
| 沙箱持有 docker.sock | 攻破沙箱 ≈ 宿主 root | 独立主机、socket-proxy 限制 API、沙箱不对外暴露 |

## 十三、安全设计

### 13.1 认证与授权

| 项 | 措施 |
| --- | --- |
| 密码 | BCrypt（cost 10）加盐；禁止明文与可逆加密 |
| 登录防爆破 | 同一账号 5 次失败锁定 15 分钟，Redis 计数 |
| 会话 | JWT 30 分钟 + Redis 白名单，支持登出与单端登录 |
| 越权（IDOR） | 提交详情/状态接口校验 `submit.userId == 当前用户`，管理员除外 |
| 管理接口 | `@AuthCheck("admin")` + 网关侧角色校验双保险 |

### 13.2 输入与输出

- 所有入参走 Spring Validation；枚举、长度、范围在 DTO 上声明，异常统一转 40000。
- 代码只接受白名单语言，UTF-8 大小 ≤ 65,536 字节，拒绝二进制与超长行；提交前做一次语法预检（可选）。
- 题面存 Markdown，渲染前用白名单过滤（禁 `script`、`iframe`、`on*` 属性），前端用 DOMPurify 二次清洗，防存储型 XSS。
- 判题输出超过字节上限时终止，防止以截断文本误判通过。隐藏用例的输出仅供内部比对，公开诊断以纯文本显示。

### 13.3 数据与日志

- 日志脱敏：不打印 `code`、token、密码；异常栈截断到 2KB。
- SQL 全部参数绑定，禁止 `${}` 拼接；数据库账号只授予业务表的 CRUD 权限。
- 备份：MySQL 每日全量 + binlog，保留 7 天；用例文件单独备份。

### 13.4 沙箱加固

| 风险 | 措施 |
| --- | --- |
| 读取宿主文件 | 只挂载代码/产物卷，禁用其他挂载；容器 `--read-only` + tmpfs |
| 对外攻击 | `--network none`，DNS 与出网全部禁止 |
| 资源耗尽 | 按题目版本配置总内存上限、CPU 1 核、pids 64、截止回收 |
| 提权 | 非 root、删除全部 Linux capabilities、禁止取得新权限，并保留 Docker 默认 seccomp |
| 沙箱服务被攻破 | 独立执行节点与 Docker Engine，只允许判题服务经私网访问 |

> 明确认知：持有 `docker.sock` 的服务一旦被攻破等同于宿主 root。简历项目可接受，但面试被问到时要说得出这个风险和缓解方案。

### 13.5 运维

- Actuator 仅内网开放，`/actuator/env` 等敏感端点关闭。
- Nacos 控制台改默认密码，生产不开公网。
- 依赖定期升级，关注 Fastjson、Log4j 类漏洞。

## 十四、容量与性能基线

设计假设为日提交 5,000 次，20 QPS 为短时突发。平均判题 3 秒、每节点 4 个执行槽时，理想吞吐约为 1.33 次/秒。若以 20 QPS 持续 10 秒，预计净增约 187 条任务。持续 60 秒将净增约 1,120 条，需限流或扩容。模型未计共享资源争用。轮询另算负载，按活跃轮询页面数除以平均间隔估算。例如 600 个页面按 4 秒间隔查询约为 150 GET/s。持续积压时按最近已完成吞吐估算排队，拒绝新任务前继续允许幂等查询和状态读取。

初始背压阈值为最老排队 30 秒告警、60 秒拒绝新提交，未终结任务 1,000 为应急水位。上线前压测校准阈值，并分别记录受理 P99、排队及执行 P95。

## 十五、待确认问题

| 编号 | 问题 | 影响 |
| --- | --- | --- |
| Q1 | 多语言顺序已确定 | 先验证 Java 配置与计量，再验证 Python、C/C++、Go，启用以第二十章验收为准 |
| Q2 | 是否需要特殊判题（SPJ） | 影响策略接口是否需要多返回值比对器 |
| Q3 | 多实例阶段采用哪一种托管对象存储 | 首版本地持久卷，扩容前迁移至共享对象存储并验证校验和 |
| Q4 | 是否需要比赛、榜单、排名 | 需要新增 contest、ranking 表与实时统计 |
| Q5 | 公开环境的可用性与恢复目标 | 本地采用 Compose；公开环境拆分业务与执行节点，高可用按目标单独设计 |
| Q6 | 是否需要 SSE/WebSocket 实时进度 | 首版采用轮询，是否引入实时推送依实测决定 |

## 十六、阶段验收清单（DoD）

| 阶段 | 验收标准 |
| --- | --- |
| P0 提交与标准判题 | AC / WA / CE 可查询。同键同载荷并发只生成一笔，同键异载荷返回 409。接受 65,536 字节并拒绝超出上限。改题后旧提交仍按固定版本执行。大于 JS 安全整数的 ID 端到端精确，非本人查询与不存在均为 404，未终态 judgeInfo 为 null |
| P1 沙箱 | 验证编译超限、单用例超时、OOM 与普通退出可区分。输出超限返回独立判定，验证三种沙箱响应互斥、越界请求返回 400、满槽返回 429，旧代次容器与卷可回收。整单中止前已有 WA 仍走系统重试，完整一轮按首个失败用例定判且通过数正确。验收计时边界及 64 MiB 最小规格 |
| P2 异步 | 移除绑定时事件可重试。模拟确认后未写 SENT、领取后未回写、回写后未 ACK，最终只产生一次终态，拒绝旧租约结果。持续 MQ 故障时排队到期进入终态并终止补投。连续沙箱 429 保留代次与截止；空出槽位可继续；超过截止终态为 QUEUE_TIMEOUT；伪造或不完整 429 走执行故障重试。沙箱 200 回显不同 submitId 或 generation 时拒绝回写，按执行故障处理。用并发屏障验证租约接管、容量退避与迟到发布回调，只有有效租约或发布令牌能更新各自行 |
| P3 发布、鉴权与统计 | 并发编辑草稿只接受一个匹配版本，发布重复请求只生成一张快照，下架后公网读取失败且旧任务仍能加载固定版本。外部伪造身份头无法读取他人提交或内部用例；模拟统计已发布但未应用，对账能补投；重复事件只递增一次 |
| P4 性能 | 持续流量从实测稳定吞吐的 70% 起，记录排队与端到端 P95。用 20 QPS 突发与状态查询并发验证限流、轮询退避、积压恢复和日志关联 |


## 十七、实施顺序与评审状态

1. 固定本章核心请求、响应与消息样例，建立 JSON 契约测试；实现提交、状态查询及唯一索引。
2. 接通 Question 版本查询与 Sandbox 执行，通过模拟响应覆盖结果归类，再验证独立执行节点。
3. 实现 Outbox、Worker 领取及恢复、统计消费和对账。逐项执行 5.8 的进程中断与重放验收。
4. 打通部署和观测，运行容量与故障演练，再调整章节十四的设计初值。

评审结论为可进入首版实现。数据库空库及已有数据升级已通过直接 SQL 验证。完整 Java 依赖组合、Compose 与 Flyway CLI、单元及集成测试、容量指标和公开运行隔离仍需验证。多语言交付设计见第二十章。SPJ、榜单、实时推送、容器池和自动发布仍待需求或测量结果。评审使用项目级 Skills 的方法，外部 gstack 运行时与独立模型复核未执行。

## 十八、框架选型与工程基线

### 18.1 技术选型与版本锁定

下表记录首版选型。当前后端依赖以[父 POM](pom.xml)和[后端 POM](oj-backend/pom.xml)为准。当前网关基于 Spring MVC，服务间调用使用 JDK HTTP 客户端，持久化使用 Spring JDBC。

| 层级 | 首版选型 | 实施要求 |
| --- | --- | --- |
| Java 构建 | Eclipse Temurin 21 LTS、Maven 3.9.x Wrapper、Maven Enforcer | 提交 Wrapper、校验 Maven 分发包、固定编译 release=21。业务 JDK 与判题 JDK 独立管理，首版均选 21 |
| 后端 BOM | Spring Boot 4.0.x、Spring Cloud 2025.1.x、Spring Cloud Alibaba 2025.1.x | 父 POM 集中锁定 BOM。业务服务使用 Spring MVC、Spring Security、Jakarta Validation 和 Actuator。Gateway 单独使用 WebFlux 与响应式 Redis 客户端 |
| 服务治理 | Nacos 3.1.x、Spring Cloud LoadBalancer、OpenFeign | 以官方 2025.1.0.0 对应 Nacos 3.1.1 为兼容联调起点。固定各环境实际 namespace ID 和配置 dataId；提交入口禁用自动重试 |
| 持久化 | MySQL 8.4.x LTS、MyBatis-Plus 3.5.18 Boot 4 Starter、Flyway | 数据库版本与驱动在集成测试中一并验证。状态迁移用显式条件 UPDATE，检查影响行数；业务事务使用 InnoDB |
| 消息与会话 | RabbitMQ 4.4.x、Spring AMQP、Redis 8.x | RabbitMQ 按 9.3 声明持久化队列与消息；Redis 用于会话、限流和题目展示缓存，判题状态存 MySQL |
| 前端 | Node.js 24 LTS、npm、Vue 3、TypeScript 5、Vite 8、Pinia 3、Vue Router 4、Monaco | 提交 Node 版本声明、packageManager 与 package-lock.json；CI 用 npm ci。Monaco 在题目页按需加载 |
| API 契约与测试 | OpenAPI 3.1.1、JSON Schema 2020-12、JUnit、Testcontainers、Vitest、Playwright | springdoc 3.0.x 仅用于开发期接口浏览；受版本控制的契约是开发和验收依据 |
| 部署与观测 | Docker Engine、Compose v2、Nginx、Actuator、Micrometer、Prometheus | 镜像固定实际补丁及 digest；结构化日志串联 traceId，Prometheus 标签使用低基数字段 |

本地数据库底座已固定 MySQL 8.4.13 与 Flyway 13.12.1，并锁定已核验的 Docker Hub OCI 索引摘要，两者均包含 linux/amd64 与 linux/arm64。其余补丁版本在骨架初始化时统一锁定到父 POM、Wrapper、前端锁文件和部署镜像清单。锁定前检查发布和支持状态，运行依赖解析、Nacos 注册发现、Flyway 空库迁移、RabbitMQ confirm/return 和网关路由冒烟。升级通过同一组测试验收。数据库底座的运行说明见 deploy/README.md。完整 Java、前端与中间件组合仍待联调。

参考 [Spring Cloud Alibaba 兼容矩阵](https://sca.aliyun.com/docs/2025.x/overview/version-explain/) · [MyBatis-Plus Boot 4 Starter](https://baomidou.com/en/getting-started/) · [SpringDoc 兼容矩阵](https://springdoc.org/) · [RabbitMQ 发布周期](https://www.rabbitmq.com/release-information) · [Vue 工具链建议](https://v3-migration.vuejs.org/recommendations.html) · [Vite 8](https://vite.dev/blog/announcing-vite8.html) · [Nacos 部署端口](https://nacos.io/en/docs/latest/manual/admin/deployment/deployment-overview/)

### 18.2 目录、迁移与数据保留

| 目录或模块 | 职责 |
| --- | --- |
| 根目录父 POM 与 Maven Wrapper | 统一依赖、插件、编译与测试版本 |
| 各业务服务的 src/main/resources/db/migration | 维护自身库的 Flyway 版本脚本。发布由迁移账户执行，随后由管理员应用表级业务权限 |
| frontend/ | ESLint、Prettier 和锁文件已配置。[前端架构设计](前端架构设计.md)描述应用、客户端生成和浏览器验收 |
| contracts/ | HTTP OpenAPI 与事件 Schema、合法及非法样例 |
| deploy/ | Compose、代理与环境变量样例。实际凭据由部署环境注入 |

User、Question、Judge 使用独立 schema 和账户；开发环境可共用 MySQL 实例。每个应用实例默认最多 8 个数据库连接，取连接等待 1 秒，此为异常等待上限；第十四章受理延迟目标仍需验证。迁移按服务执行，升级采用先扩展、迁移数据、再移除旧字段的顺序。CI 同时验证空库安装和由上一发布版升级；应用回滚依赖兼容的数据库结构。

首版用例由 Question 管理本地持久卷，文件按内容摘要存储。Judge 通过第 6.6 节的受权批量接口获取对象并核验 SHA-256，Sandbox 只接收执行所需输入。Question 多实例部署前完成共享对象存储迁移并执行版本回读测试。题目版本与判题镜像至少保留到最后一笔引用提交退出保留期。设计初值为提交及幂等记录保留 90 天、终态统计对账窗口 30 天；清理以对应任务已终结且回放窗口关闭为前提，未确认统计事件保留并告警。恢复演练同时验证数据库、用例对象、镜像和旧提交间的引用。

### 18.3 前端、认证与接口契约

前端模块边界、契约生成、部署和验收见[第十九章](#十九前端架构与实施设计)及[前端架构设计](前端架构设计.md)。

- 用户路由为 /login、/questions、/questions/:questionId、/submissions 与 /submissions/:submitId。管理员范围为题目列表、题面与用例编辑；页面守卫负责导航，角色授权由服务端执行。
- Pinia 管理会话，Bearer 令牌和最小用户资料持久化在同源 `localStorage` 的 `oj-session`。有缓存时刷新先向服务端查询当前会话，有效时留在原路由，401 或会话恢复遇到 404 时清除会话并进入登录流程。403 展示权限提示，503 保留页面和提交 ID。服务端校验每个受保护请求，采用同源 /api。
- Gateway 验证 JWT 的 iss、aud、exp 及 jti，再查 Redis 会话记录。Redis 不可用时受保护接口返回 503。登出或管理员降权须撤销会话；首版管理员由受控运维初始化，无在线角色编辑入口。密钥、数据库口令和调用方凭据经部署环境注入；内部凭据轮换先启用接收方双值，再替换调用方并撤销旧值。Nacos 共享配置只含非敏感参数。
- 管理员 API 与内部沙箱 API 已落成 OpenAPI 3.1.1。用户、公开题库、提交与查询见 contracts/oj-core.openapi.json，RabbitMQ 消息见 contracts/judge-events.schema.json。Question 内部 HTTP 路径见第 6.6 节。事件 Schema 包含 schemaVersion、必填字段及枚举。提交 API 的状态及原因码直接组合 contracts/judge-status.schema.json。以样例校验、路径映射、整套错误码、UTF-8 字节长度、BIGINT 范围和访问控制作为验收。先提交契约，再实现 DTO；CI 检测破坏性变更。

### 18.4 环境、可观测与工程验收

| 环境 | 运行方式 | 验收 |
| --- | --- | --- |
| 本地开发 | Windows 可运行 Wrapper 和前端，Linux 容器由 Docker Desktop 或 Linux Docker 提供。Compose 启动依赖；判题用可信测试夹具 | 一次从空库启动，完成登录、题目读取、提交、查询和停止重启 |
| CI 集成 | Linux runner、实际 MySQL/RabbitMQ/Redis 测试容器，沙箱合约使用测试替身 | 后端 Wrapper verify、前端类型检查与构建、Schema 校验和端到端冒烟；故障用例覆盖未路由、重复投递、迟到回写、迁移兼容性 |
| 公开部署 | 反向代理只暴露 HTTPS。业务和执行节点分离，执行节点无业务库凭据和业务卷。Nacos、数据库和中间件走私网 | 验证访问边界、恢复能力、并发及资源隔离。首版单实例依赖属于可恢复部署，高可用需单独满足目标 |

就绪检查按进程角色区分。MySQL 不可用时 Judge API 无法受理；MQ 暂时不可用且 Outbox 仍有接收余量时，API 可继续受理，Worker 单独报告不可用。依赖波动不触发存活探针重启。上线报告分别记录受理 P99、排队和执行 P95、终态分布、统计积压、恢复耗时。第十四章阈值作为压测初值。

P0 到 P2 沿用同一 202 契约及网关路径。管理员发布、沙箱容量退避及全量判题口径以第六章和第八章为准。

### 18.5 数据库专项审查修订

| 发现 | 修订 |
| --- | --- |
| TCP 探测仅检查进程 | 改为使用迁移账户实际认证并访问目标 schema |
| 应用账户的库级权限覆盖发布快照及迁移历史 | 迁移成功后执行表级授权，并回收 V1 旧授权 |
| Outbox 终态事件原唯一键包含代次 | 保留 V1，新增 Judge V2/V3，跨代次只允许一条终态事件 |
| 统计去重缺少保留期索引 | Question V2 添加 processed_at、submit_id 复合索引 |
| 连接池依赖默认设置 | 固定可覆盖的连接数与等待超时初值 |

### 18.6 接口实现与契约验收

1. 6.3.1 和 6.5 已落成 OpenAPI 3.1.1 文件。先应用 Question V5，再实现管理员 API，测试重放、下架与再发布、草稿校验与公开视图隔离。发布、恢复上架或下架更新时须在同一事务以版本条件写入并将 publication_version 增加 1。
2. 在异步链路加入沙箱容量响应及 Outbox 同代重调度。注入 429、503、超时、迟到回调和租约接管，验证按原因计数、截止时间不可延长、终态事件唯一。
3. 校验整批完成、编译拒绝、执行故障三种响应与终态字段矩阵。结果以同一批、同一固定版本为准。

### 18.7 P1 容量实测

使用固定镜像及运行节点测量单提交总墙钟时间，包含容器准备、JVM 启动、全部用例与采集。记录准备时间、用例 timeMs、整单 P50/P95、OOM 与系统重试率。加入先出现 WA、随后发生整单中止的样本，观察重复运行对吞吐的影响；据实测结果校准第十四章的排队与背压阈值。现有容量值为设计假设。

### 18.8 代码规范与风格检查

[项目代码规范](AGENTS.md) 定义命名、Java 各层职责、DTO 与实体边界、幂等事务、日志及测试规则。项目以 EditorConfig 和 Git 属性统一编码与换行，以 Checkstyle 校验 Java 风格，以 ESLint 和 Prettier 分别检查前端代码和格式。

| 配置 | 执行方式 |
| --- | --- |
| .editorconfig、.gitattributes | 编辑器及 Git 应用 UTF-8、缩进与换行规则 |
| config/checkstyle/checkstyle.xml | Checkstyle 13.4.1 校验 Java 命名、导入、缩进、大括号和行长 |
| frontend/eslint.config.mjs、frontend/.prettierrc.json | Node.js 24 环境经 npm ci 安装锁定依赖，运行 npm run lint 和 npm run format:check |
| scripts/check_judge_status.py | 核对状态 Schema、数据库和文档中的状态值 |

Maven 父 POM 已把 Checkstyle 接入 verify。前端应用建立后启用 TypeScript strict 和 vue-tsc，再把类型检查、构建及测试加入 CI。后端应用已可构建并运行检查，完整 CI 与前端应用仍待接入。

### 18.9 部署与验收入口

当前入口见[数据库部署](deploy/README.md)、[后端任务包](docs/后端任务包.md)和[前端任务包](docs/前端任务包.md)。后端可以同进程或按四个角色部署。MySQL 8.4.13、Flyway 13.12.1 和 Redis 8.10.3 已通过分进程可信夹具验收。部署参数见 deploy/backend.md。

## 十九、前端架构与实施设计

### 19.1 阶段与页面

P0 交付登录、题单、Java 解题、提交记录和状态详情。P3 交付管理员题单、题面与用例编辑、发布及下架。第 5.6、6、13.2 节定义协议与安全要求，[前端架构设计](前端架构设计.md)定义具体文件布局、模块接口和联调验收。

| 路由 | 页面与主要组件 | 数据与交互 |
| --- | --- | --- |
| `/login` | `LoginPage`、登录表单 | 登录成功后回目标页，缺省到题单 |
| `/questions` | `QuestionListPage`、筛选栏和分页表格 | 标题、标签、难度、页码放在 URL 查询参数，筛选变化重置页码 |
| `/questions/:questionId` | `QuestionDetailPage`、`QuestionContent`、`CodeEditor` | 题面与可见样例、Java 编辑器、提交操作。宽屏分栏，窄屏顺序排列 |
| `/submissions` | `SubmissionListPage`、提交表格 | 我的提交，题目和状态筛选，URL 保留分页条件 |
| `/submissions/:submitId` | `SubmissionDetailPage`、`JudgeStatusBadge`、`JudgeResultPanel` | 详情加载与轻量状态轮询，显示最后有效结果和手动刷新 |
| `/admin/questions` | `AdminQuestionListPage`、草稿及发布状态表格 | 查看草稿、已发布、已下架题目，新建草稿后进入编辑 |
| `/admin/questions/:questionId/draft` | `AdminQuestionDraftPage`、`QuestionDraftForm`、`QuestionCasesEditor` | 题面与用例分设页签，显式保存，基于已保存版本发布或下架 |

`AppShell.vue` 提供题单、提交和会话导航，管理员入口按已校验的会话角色显示。根路由重定向到题单，未知路由显示应用内 404。页面处理加载、空列表、失败及重试，状态和错误信息同时有文本提示。使用 Naive UI 的表单、表格、分页、对话框和反馈组件，按页面显式导入组件。应用外壳和题目分栏用原生语义元素和 CSS 实现。动态更新的判题结论使用礼貌播报，编辑器和表单保留键盘操作。

页面异常降级、用户恢复动作和反馈分级见[前端架构设计第十四章](前端架构设计.md#十四开发调试与异常兜底)。

### 19.2 模块、状态与会话

| 位置（相对 frontend/） | 职责 |
| --- | --- |
| `src/main.ts`、`src/App.vue`、`src/router/` | 初始化 Pinia 和 Router，路由级动态加载，集中处理导航与会话失效 |
| `src/pages/`、`src/components/`、`src/composables/` | 按题目、提交、管理组织页面与组件，页面异步加载。轮询入口为 `src/composables/useSubmissionPolling.ts` |
| `src/stores/session.ts` | 内存 token、用户摘要、会话代次。登录、登出或失效时更新代次 |
| `src/api/` | HTTP 基础传输，`auth.ts`、`questions.ts`、`judge.ts`、`admin.ts` 负责业务操作、校验和错误映射，`generated/` 存放生成产物 |

页面调用业务 API 或组合式函数。列表结果、表单、源码、重试快照和请求控制器归当前页面。提交成功跳转时，用内存中的单次导航交接传递已验证的 `submitId` 与接收时刻，详情页按 ID 消费；直接打开详情链接时独立加载。参数或筛选变化取消旧读请求，更新前同时核对请求实例与当前路由。时间按 RFC 3339 UTC 解析，用 `Intl.DateTimeFormat` 和 `Asia/Shanghai` 显示。

启动时会话为空。守卫把受保护页面导向登录，通过已知同源、可解析的受保护路由保留完整目标路径和查询参数。登录后重新检查目标权限。HTTP 层仅对受保护请求附加 Bearer token。并发 401 只让匹配请求发出时会话代次的当前会话失效一次，随即取消其读请求和轮询并进入登录。登录请求的 401 留在表单显示。显式登出尝试服务端撤销并清除本地会话；撤销结果未知时提示用户。403、404 和 503 按业务操作处理，503 保留当前路由、最后一次有效数据和提交 ID。

### 19.3 浏览器 API 契约与生成

采用 `openapi-typescript` 生成 OpenAPI 3.1 类型，`openapi-fetch` 提供有类型的 Fetch 调用。输入使用完整浏览器路径，例如 `/api/judge/submit`，客户端使用同源地址，代理保持 `/api` 前缀。管理员的七个现有操作从 [发布与沙箱契约](contracts/oj-publication-sandbox.openapi.yaml) 生成公开投影，脚本明确列出操作并保留其可达依赖。浏览器生成物只包含公开操作。

| 实施阶段 | 浏览器契约输入 |
| --- | --- |
| P0 | 使用已交付的 `contracts/oj-core.openapi.json`，其中定义 `POST /api/user/login`、`POST /api/user/logout`、`GET /api/question/list`、`GET /api/question/{id}`，以及第 6.4 节的提交、状态、详情和我的提交。以已交付契约解析登录、退出、分页和 202 Location。题面中的样例使用 Markdown，重试头以 Gateway 实际响应为准 |
| P3 | 增加现有管理员公开投影。`GET /api/question/admin/list` 已由首版后端按管理员权限实现，采用第 6.1 节分页。列表至少有 `questionId`、草稿标题、发布状态、`draftVersion`、`publicationVersion` 和 `publishedRevisionId`，用合成样例验证草稿及下架题目可见。详情继续用现有草稿接口 |

P0 的判题状态和详情组合 [判题状态 Schema](contracts/judge-status.schema.json)。`npm run generate:api` 从核心 OpenAPI 和管理员公开投影分别生成类型，再从权威状态 Schema 生成 Ajv 2020-12 独立校验器，产物写入 `src/api/generated/`。Zod 校验 API 层使用的其他响应字段。CI 在干净环境重新生成并核对产物，同时校验样例。新字段以可选扩展为主。

业务 API 将响应视为 `unknown`。按 HTTP 状态和媒体类型解析外层 `code`、`message`、`data`，校验对应数据及头字段后返回可辨识的成功或失败结果。失败保留 HTTP 状态、可用的业务码、`reasonCode`、重试时间和可用的请求关联 ID。代理返回非 JSON 错误时按 HTTP 状态处理，成功响应无法校验时显示协议错误。ID 先检查正十进制格式，再按长度及字典序校验 BIGINT 上限，全程保持字符串。只有经过检查的同源状态路径、且路径 ID 与响应中的 `submitId` 一致时才采用 Location。接口日志和测试失败输出避免转储 token、源码和用例。

参考 [OpenAPI TypeScript](https://openapi-ts.dev/introduction) · [openapi-fetch](https://openapi-ts.dev/openapi-fetch/) · [Ajv 独立校验器](https://ajv.js.org/standalone.html)。

### 19.4 题面、编辑器与写操作

题面及管理预览共同使用 `QuestionMarkdown`。Markdown 解析器禁用原始 HTML，渲染结果按第 13.2 节白名单经 DOMPurify 清洗，然后进入唯一的 HTML 渲染入口。样例、代码及判题消息按文本渲染。

`CodeEditor.vue` 在题目详细数据加载后异步挂载。组件模块使用 Monaco ESM 编辑器和 Java 语言注册项，通过 Vite `?worker` 导入编辑器 worker，由 `MonacoEnvironment.getWorker` 创建。worker 与应用静态文件同源。Java 首版提供语法着色和基本编辑，编译和诊断来自判题服务。每道题持有独立 `Main.java` 模型，切题或卸载时释放编辑器、模型和订阅；加载失败可切到文本输入并保留当前源码。源码保留于页面内存。

点击提交时使用 `TextEncoder` 检查 65,536 字节上限，并检查空白输入。保留原始源码和语言、题目 ID，生成一次 `crypto.randomUUID()`，把键和载荷作为本次意图的快照。发送中禁用重复提交。网络超时、结果未知或可重试错误时提供「重试本次提交」，按原快照和原键发送，429/503 需等待 Retry-After。编辑后的代码通过「发起新提交」生成新键。409 展示冲突，避免静默换键。当前页面仍匹配原题目且会话代次有效时，已校验的 202 导航到详情；页面已切换时忽略旧响应的导航。刷新导致快照丢失时可通过提交记录确认受理结果。

管理员编辑页按题目串行执行写操作。保存题面与替换用例共享 `draftVersion`，每次成功后以服务端返回值更新。发布仅使用已保存的 `draftVersion` 与 `publicationVersion`，先提示保存未提交的改动。遇版本冲突读取最新草稿，同时保留本地编辑，用户确认差异后再覆盖或重做。按 `reasonCode` 区分版本冲突、用例未就绪及从未发布。写请求超时先读取最新草稿或发布状态，确认版本和内容后由用户选择是否重发。

参考 [Monaco ESM 与 Vite 集成](https://github.com/microsoft/monaco-editor/blob/main/docs/integrate-esm.md)。

### 19.5 状态详情与轮询

`useSubmissionPolling` 接收当前提交 ID、首查时间和带 `AbortSignal` 的查询函数。详情页复用已校验数据，详情字段和轻量状态分开保存。直接打开详情时以详情请求作为初始读取，初始状态为终态就不启动轮询；刚受理的提交约 1 秒后先查轻量状态，首次状态请求结束后可读取详情元数据。详情请求只填充元数据或作为直接打开时的初始状态，后到的详情结果不得覆盖已更新的轮询状态。

```text
提交受理 → 约 1 秒后首查 → 非终态 → 2 秒 → 4 秒及少量抖动 → 后续约 4 秒
                             │
                             ├─ 429 / 503 → 等待 Retry-After 后继续
                             ├─ 临时网络错误 → 按当前退避继续
                             └─ 终态 / 401 / 403 / 404 / 到截止 → 停止
```

- 一次查询完成后才安排下一次，使用单次定时器和 AbortController。30 秒窗口从 202 受理时刻或直接打开详情时开始，计入后台时间和等待时间。退避和时间窗使用单调时钟。后台清除定时器并中止在途状态查询，前台恢复时在剩余窗口内补查，仍受服务端等待时间约束。
- 429/503 的有效整数秒 Retry-After 是最短等待，与本地退避取较晚时间。缺失或不合法时采用本地退避。直接打开详情时，初始详情读取的临时失败也按同一规则调度轻量查询。若下一次可查时刻已超出 30 秒窗口，则结束自动查询。手动刷新只查询一次，仍受 Retry-After 与单在途约束。
- 切换提交、会话失效与组件卸载都清理定时器、取消读请求并使旧请求实例失效。写入状态前验证会话、请求实例和回包 ID。到截止取消在途自动状态请求，保留 ID、最后有效结果和手动入口。状态查询设置 `cache: 'no-store'`，终态展示按契约允许的指标与空值。协议校验失败停止自动查询，并保留最后有效结果供用户手动重试。

### 19.6 开发、构建与托管

- Node.js 24 LTS 及 npm 补丁版本随工程初始化锁定。Vite 8 监听本地 5173，用 `server.proxy` 将 `/api` 原样代理到默认 `http://127.0.0.1:8100`。容器联调可用仅开发服务器读取的配置指定 Gateway 地址。浏览器始终访问相对路径。
- 使用 Vue Router history 模式。TypeScript 应用配置开启 `strict`、`noEmit` 和 `verbatimModuleSyntax`，应用、Vite 配置和测试分别划定类型检查范围。Vite 和 TS 共享路径别名。采用 `vue-tsc` 检查 SFC。脚本包括 `dev`、`typecheck`、`build`、`generate:api`、`test`、`test:e2e`，沿用 lint 与格式脚本。
- Nginx 托管 `dist/` 并转发 `/api` 与 `/api/`，上游地址不带 URI，保留路径、查询参数、响应状态、Location 和 Retry-After。API 路由独立于 SPA 回退，代理和网关限制与第 6 节协调，尤其允许管理员用例 JSON 的 16 MiB 契约上限。受保护 API 缓存关闭，透传 no-store。应用页面支持深链接回退到 `index.html`，静态资源缺失返回 404。HTML 每次验证缓存，带内容哈希的资源长期缓存。生产验收同时验证脚本与 worker 的 JS MIME、同源加载及发布切换后旧资源的可用性。
- 按路由拆包，登录、题单和提交页的资源请求不包含 Monaco、编辑器 worker 或管理员工具。上线前以生产构建的网络请求和产物验证拆包。

参考 [Vite 8 代理配置](https://v8.vite.dev/config/server-options#server-proxy) · [Vue 类型检查](https://vuejs.org/guide/typescript/overview)。

开发与生产诊断、请求追踪、source map 和路由资源加载恢复见[前端架构设计第十四章](前端架构设计.md#十四开发调试与异常兜底)。

### 19.7 交付顺序与前端验收

| 批次 | 交付与验收 |
| --- | --- |
| 前端骨架 | Node 24 下运行 `npm ci`，打通应用路由与 Vite 代理。CI 依次检查生成产物、lint、格式、类型、Vitest、生产构建和 Playwright |
| P0 契约及业务 | 对照 19.3 已交付的 P0 契约和前端设计的降级规则，补齐联调样例。按登录 → 题单与 Java 编辑 → 受理与结果 → 提交历史顺序打通。允许测试服务器先用契约夹具推进，阶段验收需通过实际 Gateway |
| P3 管理 | 先落实管理员分页契约和现有写接口验收，再接管理端列表、编辑、发布和下架 |

| 测试层 | 覆盖范围 |
| --- | --- |
| 契约与 Vitest | 202/Location、错误包装体、非法响应、超过 JS 安全整数的 ID、状态联合、UTC 展示和 UTF-8 字节边界。用固定时钟、随机数与可延迟请求验证约 1/2/4 秒调度、单在途、后台恢复、429/503 的 Retry-After、30 秒截止、401/403/404 和终态停止、切提交与过期响应隔离 |
| Vitest 业务流程 | 同一次提交超时后原键原载荷重试，编辑后新提交使用新键，并发 401 只清一次会话，旧会话迟到 401 不影响新登录。管理员版本冲突、超时回读，以及未保存编辑保留 |
| Playwright P0 | 登录回原页、有效会话刷新恢复与失效后重登、按题目提交并查看 AC/WA/CE、提交记录与深链接、大 ID 保真、跨提交迟到回包、503 恢复及手动刷新。验证题面清洗、Monaco 按需与 worker 加载、非本人和不存在提交的同等 404 |
| Playwright P3 与生产冒烟 | 管理员创建、编辑、冲突恢复、发布、下架与普通用户 403。通过 Nginx 验证公开深链接、API 错误状态、Location/Retry-After、合法用例体大小和 worker 静态资源 |
| P4 并发验证 | 在第十六章的 20 QPS 提交突发中同时运行前端轮询，记录状态查询频率、429/503 后的实际重试间隔和积压恢复时间，确认浏览器切后台、到截止或收到终态后停止自动流量 |

上述条目补充第十六章的 P0、P3、P4 验收。工具链补丁版本、生成器处理外部 Schema 引用及 Monaco 导出路径在骨架批次用干净安装、样例生成和生产构建验证。

## 二十、多语言判题与资源计量

本章定义 Java、Python、C、C++、Go 的多语言判题设计与验收要求。v1.9.0 的 Java 基线是升级来源。以下定义新增 OpenAPI、Judge V4 迁移与多语言 Runner 的交付和验收要求。首期统一采用单文件、标准输入输出、已发布的用例及既有比较规则。题目级语言限制、分语言时空限制、在线编辑语言配置及按语言排名留待独立评审。

### 20.1 语言配置与数据归属

Judge 通过新增 Flyway V4 建立 `judge_language`，按下表定义列和约束。语言编码沿用 `question_submit.language` 的 ASCII 二进制比较。五个编码均兼容既有请求摘要的语言字节上限。

| 列 | 定义 |
| --- | --- |
| `code` | `VARCHAR(32)`，ASCII、二进制排序，不可空，主键。首期种子为 java、python、c、cpp、go |
| `display_name` | `VARCHAR(64)`，不可空。分别展示 Java、Python、C、C++、Go |
| `sort_order` | `SMALLINT UNSIGNED`，不可空。按该列和 code 稳定排序 |
| `enabled` | `TINYINT UNSIGNED`，默认 0，限制为 0 或 1 |
| `image_digest` | `VARCHAR(71)`，ASCII、二进制排序，可空。非空时须满足 `sha256:[0-9a-f]{64}` |
| `toolchain_version` | `VARCHAR(64)`，可空。启用记录必须同时有合法摘要以及非空白工具链版本 |

迁移初始化五条停用记录，与环境无关。部署流程用单次事务写入与实际镜像一致的版本及摘要，再启用对应记录。更新 V4 的表级授权，Judge 应用只有该表的 SELECT 权限，部署账户负责变更；旧版本迁移不改写。Java 受理切换前从现有部署的固定摘要初始化并验收。可信夹具环境只启用 Java，沿用现有夹具摘要和测试入口；生产配置禁止启用该摘要。

提交沿用 `question_submit.language` 和 `image_digest` 保存受理快照，既有记录原样保留。两列不关联当前启用的配置；停用或替换镜像后原记录仍可读取和执行。资源汇总沿用 `question_submit.judge_info`。首期不新增逐用例明细表和资源索引，Outbox 信封及 Question 数据库维持原结构。

### 20.2 API、受理与异步执行

- 新增登录后可读的 `GET /api/judge/languages`，由现有 Judge 网关前缀转发。HTTP 200 的 `data` 为有序数组，每项仅含 `code`、`displayName`、`toolchainVersion`。无已启用语言返回空数组，读取失败返回 503 及整数秒 Retry-After。响应设为 `Cache-Control: no-store`。
- 提交入口先校验登录、字段格式及 UTF-8 字节上限，沿用既有请求摘要编码，随后查询幂等键。同键同载荷重放返回原 202 和 Location，同键不同载荷返回 409。这两条规则优先于新请求的语言启用、题目发布和容量检查。
- 新提交检查容量并解析权威题目版本，远程调用在事务外完成。进入写事务后对语言配置行使用 `SELECT … FOR SHARE`，使用同一行的启用状态与摘要插入提交和首条 Outbox。语言未知或停用返回 400，原因码为 `LANGUAGE_UNAVAILABLE`，页面可据此刷新语言列表。遇到该分支时先退出事务并再查一次幂等键，覆盖首查后已受理且随后停用的并发请求。配置读取失败返回 503 及 Retry-After，沿用既有错误结构。部署禁用与并发提交以配置行上锁顺序为准。唯一键冲突后在新事务读回原提交。
- Worker 的两种领取消费路径均从提交行读出语言和摘要，重试与租约回收沿用原快照，沙箱请求据此绑定执行环境。RabbitMQ 与数据库队列执行同一规则。所有终态写入沿用当前代次、owner 和租约校验。
- 核心 OpenAPI 补齐语言列表、提交枚举及错误样例，提交列表和详情同步扩展语言字段。内部 OpenAPI 扩展 Sandbox 的语言枚举与执行语义，按现有状态 Schema 和事件 Schema 保持终态与事件结构。网关继续隔离内部沙箱接口。发布实现时从 OpenAPI 再生前端类型与客户端。

### 20.3 执行镜像与用例预算

| 语言编码 | 源文件 | 准备与运行方式 |
| --- | --- | --- |
| `java` | `Main.java` | Java 21，编译为 class，执行 Main |
| `python` | `main.py` | 固定版本 CPython 3，先做语法检查，每例启动独立解释器 |
| `c` | `main.c` | 固定版本 GCC，使用 C17，运行本地可执行文件 |
| `cpp` | `main.cpp` | 固定版本 GCC/G++，使用 C++17，运行本地可执行文件 |
| `go` | `main.go` | 固定版本 Go，单文件 main 包，使用镜像内置标准库，运行本地可执行文件 |

镜像按语言独立发布并固定摘要。Runner 的部署清单将 `(language, imageDigest)` 映射为本地预拉取镜像及对应执行规则，可为同一语言并存多个摘要。入口校验该组合。文件名、工具链参数、产物类型及入口由受信配置定义。Java 只接收有界的 class 产物，C、C++、Go 只接收固定名称和受控大小的常规文件，Python 以只读源码运行。产物需校验路径和类型，按提交及代次隔离，运行时只读挂载。镜像、编译与运行容器继续遵守第 9.5 和 13.4 节的权限及资源约束。

首期题目限制仍为每例 1–3,000 ms、64–256 MiB、1–16 个用例。准备阶段（编译或语法检查）统一用 10 秒和 256 MiB，整单硬截止为 60 秒。发布沿用 `11,000 + 用例数 × (timeLimitMs + 500) ≤ 60,000`，整个准备、逐例创建与执行、计量及回收均计入整单预算。启用前在真实节点测试 Go 冷编译及最大合法用例组合。某工具链达不到现有预算时，保持该语言停用，实测后统一评审 Question 发布校验、Runner 入口、Judge 请求超时和执行租约，避免单侧放宽。达到编译预算按编译资源超限处理，整单截止或执行基础设施故障按第 8.4 节重试。

### 20.4 运行耗时、峰值内存与落库规则

| 指标 | Runner 单用例字段 | Judge 公开汇总 |
| --- | --- | --- |
| 运行耗时 | `timeMs`，非负整数毫秒。以可信执行器的单调时钟，从即将启动用户程序到进程退出或触发主动终止为止 | `judgeInfo.time`，完整批次中的最大耗时 |
| 峰值内存 | `memoryKiB`，可空的非负整数 KiB。运行容器所处记账范围的内存高水位，内核字节计数向上取整 | `judgeInfo.memory`，完整批次中所有内存读数均有效时取最大值，否则为空 |

- 时间包含 JVM、解释器等运行时启动，超时与记录共用计时起点。将可信启动器以只读方式挂入容器，执行用户程序前记录起点，由同一单调时钟域的可信生命周期观测记录用户主进程退出时间。开始与结束信号须通过用户程序不能写入的通道传输，计时使用事件时间戳。输出管道排空、结果比对和回收仅计入整单耗时。对主动超时以用例截止时刻作为结束点。计时信号缺失时按执行故障重试。上线验收对照独立事件时间戳检查计时误差。若整个运行容器因 OOM 退出且缺少进程退出信号，使用可信 OOM 证据和宿主观测到的停止时间。
- 在 Linux cgroup v2 采用每用例独立、由宿主可信组件管理的专用父 cgroup，将该用例的容器放在其下。启动前验证 Docker 的 cgroup 驱动和归属、父组层级记账及 `memory.peak` 可读。该父组须覆盖容器及其子进程，宿主采集器在组外运行。等待容器退出或强制终止并确认子进程结束后读取父组，再由 Runner 回收。启动与定期回收同时核对归属该 Runner 的残留容器和计量组，避免影响仍有执行租约的用例。节点启动验收须验证容器自己的 cgroup 消失时父组仍保留高水位。挂载和权限沿用执行隔离边界，用户代码不能访问采集器或变更记账范围。
- 正常退出、普通非零退出、输出超限、超时与 OOM 都尝试采样。内存采集失败时返回空，并按执行节点及语言记录完成用例数和缺测数；计量节点启用验收要求短时峰值、OOM 和强制终止均能测得。继续使用 Docker 或内核的可信 OOM 证据判限，禁止从峰值、限制值、瞬时采样或退出码推算 OOM 和内存读数。并发超限仍按第 5.3 节的首个可信终止原因归类。
- 整批完成才汇总，失败用例也纳入汇总。编译失败、编译资源超限或 SYSTEM_ERROR 的运行指标均为空。失败代次的部分测量不会混入下一代次。Judge 验证用例数量、顺序与计量字段后，在现有终态写回事务内保存汇总。旧提交无需回填。编译、排队、整单耗时可作运维指标，保持与公开运行指标分开。逐用例读数不进入公开接口或统计消息。

三个用例耗时为 12、28、19 ms，峰值分别为 8,192、7,168、10,240 KiB 时，公开结果为 `time=28` 和 `memory=10240`。两项最大值可来自不同用例。若任一用例内存缺测，仍返回 `time=28`，内存为空。

### 20.5 前端交互

题目详情加载语言目录，优先选择可用的 Java，否则采用服务端排序首项。列表为空或暂不可读时保留题面和当前源码，提示原因，禁用新提交，并允许重试加载。按题目和语言分别保存页面内草稿，首次选中使用该语言模板，切换时更新 Monaco 模型、语法高亮及入口说明，失败回退为带语言标签的文本框。源码不进入持久化浏览器存储。

请求在途禁用语言切换及重复提交。点击提交时保存题目、语言、源码和幂等键作为完整意图。超时或可重试响应沿用该意图。切换语言或修改源码后发起新提交时使用新键；旧意图受理状态可通过提交记录核对。`LANGUAGE_UNAVAILABLE` 留下草稿并刷新目录，由用户重新选择。显示语言使用稳定编码映射，停用语言的历史提交照常显示。结果组件统一展示「最慢用例耗时」和「峰值内存」，按 ms 与 KiB 显示；缺测或无运行值显示「未测得」，实测零值照常展示。

### 20.6 发布步骤与验收门槛

1. 执行 Judge V4 迁移和表级授权。验证空库、V3 升级、运行账号只读、历史 Java 提交及未完成任务。部署兼容旧 Java 摘要的 Runner，验证计量，再部署多语言 Judge；全部 Worker 升级前只开放 Java。保持既有 Java 配置和摘要可用于回滚。
2. 先用 Java 验证新语言目录、幂等、同提交快照和真实资源计量。再依次验证 Python、C/C++、Go。启用或切换摘要前确认 Judge 所有可达 Runner 均已安装并验收对应组合，发布时同步登记工具链版本和摘要。
3. 对每种语言运行 AC、WA、源码错误、运行错误、超时、OOM、输出超限及整单截止场景。验证短程序计时、内存瞬时峰值和子进程归属、强制终止后的采样、缺测汇总、最大合法用例组合及容器回收。留存执行节点、内核、Docker 驱动、工具链版本和镜像摘要作为验收证据。验证 SQL Outbox 和 RabbitMQ 两条执行路径。
4. 验证前端语言切换、草稿恢复、幂等重试、语言停用与历史详情，校验状态契约、客户端生成物和接口错误样例。数据库并发测试覆盖启停与受理交错、镜像切换和同键并发。
5. 如需回滚，先停止接收受影响语言的新提交。保留认识旧摘要的 Runner 与 Worker，直至所有引用相关语言和摘要的待处理、执行中及可重试任务均已收敛；再移除旧镜像。整体退回仅支持 Java 的版本时，还应保留能读取非 Java 历史的查询契约和前端版本。DB 迁移保持前向，停用时不删除配置行和提交记录。
