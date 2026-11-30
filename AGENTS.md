# OJ 项目代码规范

本规范对应 v1.9.0 架构基线。服务边界、数据归属和状态迁移以[架构设计](在线判题系统（OJ）-架构设计框架.md)为准。接口字段以 `contracts/` 中的契约为准，持久化结构以各服务的 Flyway 迁移为准。涉及多处的行为变更应一并更新契约、代码和对应验收。

## 通用风格

- 文本使用 UTF-8、LF 和文件末尾换行。Java、SQL 和 Python 使用 4 空格缩进，前端、JSON 和 YAML 使用 2 空格。Windows 批处理使用 CRLF。
- 标识符使用清晰的英文业务词汇，沿用规范中的 `submitId`、`revisionId` 和 `generation`。带单位的数值在名称或契约中标明单位，例如 `leaseUntil`、`timeLimitMs`、`memoryLimitKiB`。
- 注释说明业务约束、重试安全性或有意的取舍。公共契约与状态转换变更时同步更新可验证的规范和样例。
- 自动生成的客户端放在 `frontend/src/api/generated/`。修改生成器输入并重新生成。提交范围保持在本次任务涉及的模块。

## Java 命名与分层

- 使用 Java 21。包名全小写，类、接口和 record 用 PascalCase，变量和方法用 lowerCamelCase，常量用 UPPER_SNAKE_CASE。
- 一行最多 120 列，使用大括号。静态导入放在最前，再按 JDK/Jakarta 与其他包分组，组内按字典序排列并显式导入。禁止星号、重复和未使用的导入。
- Controller 使用 `SubmitController` 等业务名，负责解析、校验和鉴权上下文传入。HTTP 入出参使用 `SubmitCodeRequest`、`SubmitCodeResponse` 等独立类型。
- 应用服务使用 `SubmitCodeService` 等用例名，负责事务与业务编排。接口用于存在替代实现的边界，例如 `CodeSandbox`；有单一实现且无替换需求的服务可使用具体类。远程接口使用 `QuestionClient` 等名称。
- Mapper 负责所属服务的持久化查询及条件更新，使用 `QuestionSubmitMapper` 等类型。数据库实体留在所属服务，HTTP DTO、消息和实体分别定义。跨服务契约进入共享契约模块，业务服务的内部模型留在本模块。
- Gateway 可依赖 `oj-common`；业务调用通过现有网关路由或明确的服务 Client 完成。依赖使用构造器注入，组件实例避免保存请求状态。

## API、事务与错误

- Controller 通过统一异常处理映射 HTTP 状态、业务码及 `reasonCode`。网关传入的身份需先验证调用方。请求和响应按契约保留字符串 ID，避免前端将 BIGINT 转为 `number`。
- 应用服务负责数据库事务。包含远程调用的流程将事务限定在本地读写与原子更新范围内。执行、投递等待在事务外进行；必需的提交状态与 Outbox 事件同事务持久化。
- 状态迁移使用条件更新并检查影响行数。执行租约匹配代次与 owner，发布回写匹配 claim token；需要同时访问两行时先锁提交行，再锁 Outbox。消息在所需事务提交后确认。
- SQL 使用绑定参数，排序字段使用白名单。迁移按服务独立编号，新增变更用下一版本，保留已执行迁移。数据库时间使用 UTC。
- 日志要能关联请求、提交与事件，使用结构化时间、`traceId`、`submitId`、`eventId`、`generation` 和结果分类。凭据、源码、隐藏用例、预期输出与完整 SQL 参数禁止写入日志。

## 前端代码与状态

- 使用 Vue 3、TypeScript 和 `<script setup lang="ts">`，组件文件用 PascalCase，例如 `SubmissionStatus.vue`；组合式函数用 `useSubmissionPolling.ts`；Pinia store 使用 `useSessionStore` 等名称。
- 页面按题目、提交、管理员等业务组织。API 模块管理 HTTP 调用、类型和业务码处理；页面负责展示，轮询和取消写在组合式函数；Pinia 保留会话和确需共享的状态。
- 对外部响应先做校验或由契约客户端解析；用可辨识联合区分状态和结果。组件内部优先保留具体类型，边界未知值用 `unknown` 并收窄。导航检查只影响界面，权限由后端决定。
- Bearer 令牌与最小会话资料可持久化到同源 localStorage 的 `oj-session`，刷新后的恢复和失效行为按前端架构约定。页面切换取消旧状态请求，更新前确认响应属于当前提交。
- 前端由 Prettier 统一格式，使用 100 列换行目标、单引号和省略可选分号；ESLint 检查 JavaScript、TypeScript 和 Vue 语义规则。

## 测试与交付检查

- JUnit 测试类以 `Test` 或 `IT` 结尾，方法使用行为式 lowerCamelCase，例如 `reusesSubmissionIdForSameKeyAndPayload`。前端单测用 `*.test.ts`，端到端用 `*.spec.ts`。
- 依据变更验证边界。涉及 MySQL 约束、Flyway、租约或消息投递时，在实际版本的测试依赖上验证；涉及 HTTP 或事件契约时验证成功与错误样例。测试夹具使用合成账号与输入。
- 从项目根目录运行 `python scripts/check_judge_status.py`，校对判题状态契约、SQL 和文档。
- 在 `frontend/` 使用 Node.js 24 与 `npm ci`，运行 `npm run lint` 与 `npm run format:check`。格式修复用 `npm run format`。Vue 应用接入后在 CI 追加类型检查、构建和测试。
- Java 规则见 [Checkstyle 配置](config/checkstyle/checkstyle.xml)。使用 Checkstyle 13.4.1 和 Java 21。Maven 父 POM 初建时以 Maven Checkstyle Plugin 3.6.0 绑定 `check` 到 `verify`，在插件依赖中锁定 Checkstyle 版本，配置项目根目录下的规则文件，并设置 `includeTestSourceDirectory=true`。生成目录排除。

参考 [Checkstyle 配置](https://checkstyle.org/config) · [Maven Checkstyle 集成](https://maven.apache.org/plugins/maven-checkstyle-plugin/usage.html) · [Vue TypeScript ESLint 配置](https://github.com/vuejs/eslint-config-typescript)
