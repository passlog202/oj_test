# 在线判题系统（OJ）· 后端 API 参考（v1.9.0）

> 生成日期：2026-11-24
> 依据：`contracts/oj-core.openapi.json`、`contracts/oj-publication-sandbox.openapi.yaml`、
> `oj-backend/src/main/java/com/oj/**`、`oj-code-sandbox/runner.py`
> 前端状态以 `frontend/src/` 当前工作树为准。

---

## 1. 通用约定

| 项 | 说明 |
| --- | --- |
| 统一入口 | 浏览器同源访问 Nginx `:8080`，`/api/**` 反代到 Gateway `:8100` |
| 请求类型 | `application/json`；`POST /api/judge/submit` 另需 `Idempotency-Key` 头 |
| 响应包装 | `{ "code": 0, "message": "ok", "data": ... }`；失败时 `code = HTTP 状态码 × 100`，`data.reasonCode` 给出业务原因 |
| ID | 全部为十进制字符串，正则 `^[1-9][0-9]{0,18}$`，前端不得转成 `number` |
| 时间 | UTC，`DATETIME(3)`；`createdAt` 等字段以字符串返回 |
| 认证 | 业务接口 `Authorization: Bearer <JWT>`；注册、登录匿名；管理接口需要 `role=admin` |
| 内部调用 | `X-Internal-Token`（`OJ_INTERNAL_TOKEN`，支持上一代 token 轮换）；Gateway 转发使用 `X-Gateway-Token` |
| 限流/降级 | 429/503 响应带 `Retry-After`（未显式给出时统一为 `1` 秒） |
| 分页 | `current`（从 1 开始）、`pageSize`（1–100），返回 `{ records, total, current, pageSize }` |
| 判题状态 | `PENDING(0) / JUDGING(1) / ACCEPTED(2) / WRONG_ANSWER(3) / COMPILE_ERROR(4) / RUNTIME_ERROR(5) / TIME_LIMIT_EXCEEDED(6) / MEMORY_LIMIT_EXCEEDED(7) / SYSTEM_ERROR(8) / OUTPUT_LIMIT_EXCEEDED(9) / COMPILE_LIMIT_EXCEEDED(10)` |

统一异常映射见 [HttpErrors.java](../../oj-backend/src/main/java/com/oj/common/HttpErrors.java)：
400 参数/JSON 不合法、401 未认证、403 角色不足、404 不存在或无权、409 冲突、413 载荷超限、429 限流、500 未预期异常、503 依赖不可用。

---

## 2. 网关路由（Gateway）

由 [GatewayController.java](../../oj-backend/src/main/java/com/oj/gateway/GatewayController.java) 实现，仅 `distributed,gateway` profile 生效。

| 规则 | 方法 | 行为 |
| --- | --- | --- |
| `/api/{service}/**` | GET / POST / PUT | `service` 仅允许 `user`、`question`、`judge`；按 `ServiceDirectory` 解析实例，带 `X-Gateway-Token` 转发，8 秒超时。注册/登录匿名；其余请求校验 JWT 并注入 `X-User-Id`、`X-User-Role`；登出额外透传 `Authorization` |
| `/inner/**` | 任意 | 一律 404，内部接口不对外暴露 |

---

## 3. 端点总表与前端覆盖

图例：✅ 有 API 封装且有页面/流程使用；🔒 内部接口，前端不应实现。

| # | 方法 | 路径 | 归属 | 认证 | 前端状态 |
| --- | --- | --- | --- | --- | --- |
| 1 | POST | `/api/user/register` | User | 匿名 | ✅ `RegisterPage.vue` |
| 2 | POST | `/api/user/login` | User | 匿名 | ✅ `LoginPage.vue` |
| 3 | POST | `/api/user/logout` | User | Bearer | ✅ `session.logout()` |
| 4 | GET | `/api/user/current` | User | Bearer | ✅ `ProfilePage.vue` |
| 5 | GET | `/api/user/{id}` | User | Bearer | ✅ `UserProfilePage.vue` |
| 6 | PUT | `/api/user/profile` | User | Bearer | ✅ `ProfilePage.vue` |
| 7 | GET | `/api/user/list` | User | Bearer + admin | ✅ `AdminUserListPage.vue` |
| 8 | GET | `/api/question/list` | Question | Bearer | ✅ `QuestionListPage.vue` |
| 9 | GET | `/api/question/{id}` | Question | Bearer | ✅ `QuestionDetailPage.vue` |
| 10 | POST | `/api/question` | Question | Bearer + admin | ✅ `AdminQuestionDraftPage.vue` |
| 11 | GET | `/api/question/admin/list` | Question | Bearer + admin | ✅ `AdminQuestionListPage.vue` |
| 12 | GET | `/api/question/admin/{id}/draft` | Question | Bearer + admin | ✅ `AdminQuestionDraftPage.vue` |
| 13 | PUT | `/api/question/{id}/draft` | Question | Bearer + admin | ✅ `AdminQuestionDraftPage.vue` |
| 14 | PUT | `/api/question/{id}/draft/cases` | Question | Bearer + admin | ✅ `AdminQuestionDraftPage.vue` |
| 15 | POST | `/api/question/{id}/publish` | Question | Bearer + admin | ✅ `AdminQuestionDraftPage.vue` |
| 16 | POST | `/api/question/{id}/offline` | Question | Bearer + admin | ✅ `AdminQuestionDraftPage.vue` |
| 17 | GET | `/inner/question/{id}/published-revision` | Question | X-Internal-Token | 🔒 Judge 调用 |
| 18 | GET | `/inner/question/{id}/revisions/{revisionId}` | Question | X-Internal-Token | 🔒 Judge 调用 |
| 19 | GET | `/inner/question/{id}/revisions/{revisionId}/cases` | Question | X-Internal-Token | 🔒 Judge 调用 |
| 20 | POST | `/inner/question/stat-applied/lookup` | Question | X-Internal-Token | 🔒 Judge 调用 |
| 21 | POST | `/inner/question/stat-applied` | Question | X-Internal-Token | 🔒 Judge 调用 |
| 22 | POST | `/api/judge/submit` | Judge | Bearer | ✅ `useSubmitCode.ts` |
| 23 | GET | `/api/judge/status/{id}` | Judge | Bearer | ✅ `useSubmissionPolling.ts` |
| 24 | GET | `/api/judge/detail/{id}` | Judge | Bearer | ✅ `useSubmissionPolling.ts`（metadata） |
| 25 | GET | `/api/judge/list` | Judge | Bearer | ✅ `SubmissionListPage.vue` |
| 26 | GET | `/api/judge/list/all` | Judge | Bearer + admin | ✅ `SubmissionListPage.vue`（管理端） |
| 27 | POST | `/inner/sandbox/execute` | Sandbox | X-Internal-Token + 镜像摘要 | 🔒 Judge 调用 |
| 28 | GET | `/api/judge/languages` | Judge | Bearer | ✅ `QuestionDetailPage.vue` |
| 29 | POST | `/api/user/admin/register` | User | Bearer + admin | API 调用 |

22 个公开端点已接入前端页面或流程。另有 1 个仅供管理员调用的账号创建端点，以及 6 个服务间端点。

---

## 4. 用户与会话（User）

契约：`oj-core.openapi.json`；实现：[UserController.java](../../oj-backend/src/main/java/com/oj/user/UserController.java)、
[RedisSessions.java](../../oj-backend/src/main/java/com/oj/user/RedisSessions.java)、
[UserRepository.java](../../oj-backend/src/main/java/com/oj/user/UserRepository.java)。

### 4.1 `POST /api/user/register`
- 认证：匿名。
- 请求体 `Registration`：`userAccount`（3–64 个 ASCII 字符，首字符为字母或数字，其余也可用 `_ . -`）、`userPassword`（≥8 字符且 ≤72 UTF-8 字节）、`userName`（可选，缺省用账号名）。
- 成功：`200`，`data = null`；写入 `oj_user.user`。
- 错误：`400` 参数不合法；`409 data.reasonCode = ACCOUNT_EXISTS`；`413`；`429`；`500`；`503`。
- 前端：✅ `api/auth.ts#register` → `RegisterPage.vue`。

### 创建管理员 `POST /api/user/admin/register`

只有已有管理员才能调用。请求体复用普通注册字段 `userAccount`、`userPassword` 和可选的 `userName`。服务端固定写入 `admin`。已有普通用户账号与管理员账号遵守同一个唯一约束。

```json
{"userAccount":"qa-new-admin","userPassword":"ExamplePass123","userName":"测试管理员"}
```

- **201** 返回 `Location: /api/user/{id}`，响应中的 `data` 包含字符串 `id`、`userAccount`、`userName` 和 `userRole`。
- **401** 表示缺少有效会话，**403** 表示当前账号没有管理员权限。格式不合法返回 **400**，重复账号返回 **409**，原因为 `ACCOUNT_EXISTS`。
- 请求头使用已有管理员的 Bearer 令牌。新管理员使用同一登录接口取得自己的令牌。
- User 服务复用现有账号表、角色约束和密码散列。首次部署按[首个管理员初始化流程](../../deploy/backend.md#初始化首个管理员)准备账号。公开注册仍将角色固定为 `user`。

### 4.2 `POST /api/user/login`
- 认证：匿名。
- 请求体 `Credentials`：`userAccount`、`userPassword`。
- 成功：`200`，`data.token` 为会话令牌，`data.user` 包含 `id`、`userName` 和 `userRole` 等资料字段。
- 行为：校验失败计数（Redis，5 次后 900 秒窗口），成功清空计数并签发 RS256 JWT（30 分钟）。
- 错误：`400`、`401`、`413`、`429`、`500`、`503`。
- 前端：✅ `LoginPage.vue` → `session.login()`。

### 4.3 `POST /api/user/logout`
- 认证：Bearer；Gateway 透传 `Authorization`。
- 成功：`200`，`data = null`；Lua 脚本按 jti 撤销会话。
- 错误：`401`、`413`、`429`、`500`、`503`。
- 前端：✅ `session.logout()`（由 `App.vue` 调用）。

### 4.4 `GET /api/user/current`
- 认证：Bearer。
- 成功：`200`，`data = { id, userAccount, userName, userAvatar, userProfile, userRole }`。
- 错误：`401`、`404`、`429`、`500`、`503`。
- 前端：`/profile` 通过 `getCurrentUser()` 加载个人资料。浏览器通过同源 `localStorage` 保存最小会话资料与 Bearer 令牌，刷新时查询当前会话，失效后重新登录。

### 4.5 `GET /api/user/{id}`
- 认证：Bearer；路径参数 `id` 为字符串 ID。
- 成功：`200`，`data = { id, userName, userAvatar, userProfile }`。
- 错误：`400` ID 非法、`401`、`404`、`429`、`500`、`503`。
- 前端：`/users/:userId` 通过 `getUser()` 展示公开资料。

### 4.6 `PUT /api/user/profile`
- 认证：Bearer。
- 请求体 `ProfileUpdate`：`userName`、`userAvatar`、`userProfile`。
- 成功：`200`，`data = { id, userName, userAvatar, userProfile }`。
- 错误：`400`、`401`、`404`、`413`、`429`、`500`、`503`。
- 前端：`/profile` 通过 `updateProfile()` 保存个人资料，并同步导航中的昵称。

### 4.7 `GET /api/user/list`
- 认证：Bearer + admin。
- 查询参数：`current`、`pageSize`。
- 成功：`200`，分页返回用户资料（含账号与角色）。
- 错误：`400`、`401`、`403`、`429`、`500`、`503`。
- 前端：`/admin/users` 通过 `listUsers()` 分页查询，昵称链接到公开资料。

---

## 5. 题库公开接口（Question）

契约：`oj-core.openapi.json`；实现：[QuestionController.java](../../oj-backend/src/main/java/com/oj/question/QuestionController.java)、
[QuestionService.java](../../oj-backend/src/main/java/com/oj/question/QuestionService.java)。

### 5.1 `GET /api/question/list`
- 认证：Bearer。
- 查询参数：`current`、`pageSize`、`title`、`tag`、`difficulty`。
- 成功：`200`，分页返回已发布题目的公开元数据（标题、标签、难度、发布版本等）。
- 错误：`400`、`401`、`429`、`500`、`503`。
- 前端：✅ `QuestionListPage.vue`。

### 5.2 `GET /api/question/{id}`
- 认证：Bearer。
- 成功：`200`，返回题面、标签、难度与发布时间等；仅已发布题目可见。
- 错误：`400`、`401`、`404`（未发布/已下架）、`429`、`500`、`503`。
- 前端：✅ `QuestionDetailPage.vue`。

---

## 6. 管理端题目发布（Question Admin）

契约：`oj-publication-sandbox.openapi.yaml`；实现同上。

### 6.1 `GET /api/question/admin/list`
- 认证：Bearer + admin。参数：`current`、`pageSize`。
- 成功：`200`，分页返回草稿/已发布/已下架题目元数据。错误：`400/401/403/500/503`。
- 前端：✅ `AdminQuestionListPage.vue`。

### 6.2 `POST /api/question`
- 认证：Bearer + admin。
- 请求体 `QuestionFields`：`title`、`content`、`tags`（≤20 且唯一）、`difficulty`（0/1/2）。
- 成功：`201`，`Location: /api/question/admin/{id}/draft`，data 含初始元数据（draftVersion=1，publicationVersion=0，DRAFT）。
- 错误：`400/401/403/413/500/503`。
- 前端：✅ `AdminQuestionDraftPage.vue`。

### 6.3 `GET /api/question/admin/{id}/draft`
- 认证：Bearer + admin；路径参数 `id`；查询参数 `includeCases`（可返回隐藏用例，响应不可缓存）。
- 成功：`200`，草稿题面、版本、用例与限制。错误：`400/401/403/404/500/503`。
- 前端：✅ `AdminQuestionDraftPage.vue`。

### 6.4 `PUT /api/question/{id}/draft`
- 认证：Bearer + admin。
- 请求体 `ReplaceQuestionDraftRequest`：`expectedDraftVersion` + `QuestionFields`。
- 行为：行锁校验草稿版本；成功后 draftVersion+1，发布指针不变。
- 成功：`200`。错误：`400/401/403/404/409` 版本冲突/过期/`413/500/503`。
- 前端：✅ `AdminQuestionDraftPage.vue`。

### 6.5 `PUT /api/question/{id}/draft/cases`
- 认证：Bearer + admin。
- 请求体 `ReplaceQuestionCasesRequest`：`expectedDraftVersion`、`timeLimitMs`（1–3000）、`memoryLimitKiB`（65536–262144）、`cases`（1–16 条，单条输入/预期各 ≤64KiB，整批各 ≤1MiB）。
- 行为：先写内容寻址对象（SHA-256）再原子替换草稿用例集。
- 成功：`200`。错误：`400/401/403/404/409/413/500/503`。
- 前端：✅ `AdminQuestionDraftPage.vue`。

### 6.6 `POST /api/question/{id}/publish`
- 认证：Bearer + admin。
- 请求体 `PublishQuestionRequest`：`expectedDraftVersion`、`expectedPublicationVersion`、`timeLimitMs`、`memoryLimitKiB`（含校验总预算）。
- 行为：同事务校验草稿版本与发布版本，复用或创建不可变 `question_revision`，切换公开指针；支持按发布版本的幂等重放。
- 成功：`200`。错误：`400/401/403/404/409/413/500/503`。
- 前端：✅ `AdminQuestionDraftPage.vue`。

### 6.7 `POST /api/question/{id}/offline`
- 认证：Bearer + admin。
- 请求体 `OfflineQuestionRequest`：`expectedPublicationVersion`。
- 行为：下架后保留原发布指针和快照，旧提交不受影响；过期版本按冲突处理。
- 成功：`200`。错误：`400/401/403/404/409/500/503`。
- 前端：✅ `AdminQuestionDraftPage.vue`。

---

## 7. 内部 Question 接口（仅 Judge 调用）

由 `QuestionClient`（`distributed & judge`）以 `X-Internal-Token` 调用；实现见 [QuestionController.java:184](../../oj-backend/src/main/java/com/oj/question/QuestionController.java:184)。
这些接口不在 OPENAPI 公开契约中，也不应由浏览器调用（Gateway 的 `/inner/**` 直接 404）。

| 方法 | 路径 | 返回 | 说明 |
| --- | --- | --- | --- |
| GET | `/inner/question/{id}/published-revision` | `{ questionId, revisionId }` | 取当前已发布快照 ID；提交受理时固化到提交行 |
| GET | `/inner/question/{id}/revisions/{revisionId}` | `ExecutionSpec` | 执行规格：timeLimitMs、memoryLimitKiB、用例清单摘要；比较规则 `STANDARD_V1` |
| GET | `/inner/question/{id}/revisions/{revisionId}/cases` | `{ questionId, revisionId, cases[] }` | 输入/预期文本，逐条校验 SHA-256 与 64KiB 上限，1–16 条 |
| POST | `/inner/question/stat-applied/lookup` | `{ appliedSubmitIds[] }` | 批量查询已应用的统计事件（≤100 个 submitId） |
| POST | `/inner/question/stat-applied` | `null` | 应用一条终态统计；重复同事件与值幂等 |

错误：`400` 参数不合法、`401` 内部令牌无效、`404` 快照不存在、`503` 依赖不可用。

---

## 8. 提交与判题（Judge）

契约：`oj-core.openapi.json`；实现：[JudgeController.java](../../oj-backend/src/main/java/com/oj/judge/JudgeController.java)、
[JudgeRepository.java](../../oj-backend/src/main/java/com/oj/judge/JudgeRepository.java)。

### 8.1 `POST /api/judge/submit`
- 认证：Bearer。
- 必需头：`Idempotency-Key`（1–64 位 `[A-Za-z0-9._-]`）。
- 请求体 `Submission`：`questionId`（必须已发布）、`language`（`java`、`python`、`c`、`cpp`、`go`）、`code`（非空白，UTF-8 ≤65,536 字节）。
- 行为：按 `(user_id, idempotency_key)` 查重；请求哈希为 `SHA256(length||questionId||length||language||length||code)`；同键同载荷返回原 submitId，同键异载荷返回 409。活动提交 ≥1000 时返回 503 + Retry-After。
- 成功：`202`，`Location: /api/judge/status/{submitId}`，`data = { submitId }`。
- 错误：`400`（新提交的语言不可用时为 `LANGUAGE_UNAVAILABLE`）、`401`、`404` 题目不可提交、`409 data.reasonCode = IDEMPOTENCY_KEY_REUSED`、`413`、`429`、`500`、`503`。
- 前端：✅ `useSubmitCode.ts`。

### 8.2 `GET /api/judge/status/{id}`
- 认证：Bearer；仅本人或管理员。
- 成功：`200`，`data = { submitId, status, judgeInfo }`；排队/判题中 `judgeInfo = null`。
- 错误：`400`、`401`、`404`、`429`、`500`、`503`。
- 前端：✅ `useSubmissionPolling.ts`。

### 8.3 `GET /api/judge/detail/{id}`
- 认证：Bearer；仅本人或管理员。
- 成功：`200`，`data = { submitId, questionId, status, language, judgeInfo, createdAt }`。
- 错误：同 8.2。
- 前端：✅ `useSubmissionPolling.ts` 的 metadata 分支。

### 8.4 `GET /api/judge/list`
- 认证：Bearer。
- 查询参数：`current`、`pageSize`、`questionId`、`status`（Verdict 枚举）。
- 成功：`200`，分页返回当前用户提交详情。错误：`400/401/429/500/503`。
- 前端：✅ `SubmissionListPage.vue`。

### 8.5 `GET /api/judge/list/all`
- 认证：Bearer + admin。
- 参数同 8.4；成功返回全站提交。错误：`400/401/403/429/500/503`。
- 前端：`/admin/submissions` 通过 `listAllSubmissions()` 查询，支持 URL 中的分页、题号和状态筛选。

---

### 8.6 `GET /api/judge/languages`
- 认证：Bearer。
- 成功：`200`，`Cache-Control: no-store`。`data` 为已启用且执行端接受对应镜像的语言数组，按配置排序值和编码排列。每项包含 `code`、`displayName`、`toolchainVersion`。
- 错误：`401`、`503`（执行端未配置）。
- 前端：✅ `QuestionDetailPage.vue`。

## 9. 沙箱内部接口（Sandbox）

契约：`oj-publication-sandbox.openapi.yaml`；实现：[runner.py:278](../../oj-code-sandbox/runner.py:278)。
默认监听 `OJ_SANDBOX_PORT=8190`（内网），仅 Judge 可访问；请求头 `X-Internal-Token` + `imageDigest` 固定为已批准镜像。

### 9.1 `POST /inner/sandbox/execute`
- 认证：`X-Internal-Token`（HMAC 比对）。
- 请求体 `SandboxExecuteRequest`：`submitId`、`generation`、`language`、`code`、`imageDigest`、
  `cases[]`（input/expectedOutput）、`timeLimitMs`、`memoryLimitKiB`、`executionBudgetMs`。
- 限制：请求体 ≤8MiB；用例 1–16 条；内存 65536–262144 KiB；输出 64KiB/用例。
- 成功：`200`，`STATUS` + `CaseResult[]`（终止原因 `EXITED/TIMEOUT/OOM/OUTPUT_LIMIT/INVALID_OUTPUT`，逐条 timeMs/memoryKiB）。
- 满载：`429`，`data.reasonCode = SANDBOX_CAPACITY` + `Retry-After`；保证未预留资源、未创建容器。
- 错误：`400` 载荷/摘要不合法、`401` 令牌无效、`403` 镜像摘要未批准、`413` 超限、`500` 执行故障、`503`。
- 容器参数：`--network none`、`--read-only`、`--ipc none`、`--user 65532:65532`、`--cap-drop ALL`、
  `no-new-privileges`、`--pids-limit 64`、`--cpus 1`、`--memory/--memory-swap` 由 `memoryLimitKiB` 决定。
- 前端：🔒 无（由 `SandboxClient` 调用）。

---

## 10. 判题结果 `judgeInfo` 契约

终态 `judgeInfo` 由 [judge-status.schema.json](../../contracts/judge-status.schema.json) 约束：
`{ reasonCode, message, passedCount, totalCount, time, memory }`。

| 状态 | DB 值 | reasonCode |
| --- | --- | --- |
| PENDING / JUDGING | 0 / 1 | `judgeInfo = null` |
| ACCEPTED | 2 | ACCEPTED |
| WRONG_ANSWER | 3 | WRONG_ANSWER |
| COMPILE_ERROR | 4 | COMPILE_ERROR |
| RUNTIME_ERROR | 5 | RUNTIME_ERROR |
| TIME_LIMIT_EXCEEDED | 6 | TIME_LIMIT_EXCEEDED |
| MEMORY_LIMIT_EXCEEDED | 7 | MEMORY_LIMIT_EXCEEDED |
| SYSTEM_ERROR | 8 | 系统错误原因码（如 `REVISION_UNAVAILABLE`、`QUEUE_TIMEOUT`、`RETRY_EXHAUSTED`、`EXECUTION_CONFIG_ERROR`） |
| OUTPUT_LIMIT_EXCEEDED | 9 | OUTPUT_LIMIT_EXCEEDED |
| COMPILE_LIMIT_EXCEEDED | 10 | COMPILE_LIMIT_EXCEEDED |

裁决规则：整批执行，按首个失败用例定判，`passedCount` 返回实际通过数；输出规范化忽略行尾空格与 CRLF 差异。

---

## 11. 用户资料与管理端入口

| 后端接口 | 前端 API 封装 | 页面/流程 | 说明 |
| --- | --- | --- | --- |
| `GET /api/user/current` | `getCurrentUser()` | `/profile` | 加载当前账号、角色和资料 |
| `GET /api/user/{id}` | `getUser()` | `/users/:userId` | 展示昵称、头像和简介 |
| `PUT /api/user/profile` | `updateProfile()` | `/profile` | 编辑个人资料 |
| `GET /api/user/list` | `listUsers()` | `/admin/users` | 分页查看账号和角色 |
| `GET /api/judge/list/all` | `listAllSubmissions()` | `/admin/submissions` | 筛选全站提交并查看判题详情 |

---

## 12. 契约与实现索引

| 内容 | 文件 |
| --- | --- |
| 核心 API 契约（14 个公开路径） | [oj-core.openapi.json](../../contracts/oj-core.openapi.json) |
| 管理端/内部/沙箱契约 | [oj-publication-sandbox.openapi.yaml](../../contracts/oj-publication-sandbox.openapi.yaml) |
| 判题状态契约 | [judge-status.schema.json](../../contracts/judge-status.schema.json) |
| 判题事件契约 | [judge-events.schema.json](../../contracts/judge-events.schema.json) |
| 网关 | [GatewayController.java](../../oj-backend/src/main/java/com/oj/gateway/GatewayController.java) |
| 用户 | [UserController.java](../../oj-backend/src/main/java/com/oj/user/UserController.java) |
| 题目 | [QuestionController.java](../../oj-backend/src/main/java/com/oj/question/QuestionController.java) |
| 判题 | [JudgeController.java](../../oj-backend/src/main/java/com/oj/judge/JudgeController.java) |
| 沙箱 | [runner.py](../../oj-code-sandbox/runner.py) |
| 统一响应与异常 | [Api.java](../../oj-backend/src/main/java/com/oj/common/Api.java)、[HttpErrors.java](../../oj-backend/src/main/java/com/oj/common/HttpErrors.java) |
| 前端 API 模块 | `frontend/src/api/{auth,questions,judge,admin}.ts` |
