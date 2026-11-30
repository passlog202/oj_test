# OJ v1.9.0 Postman 接口测试

面向当前 4173 预览入口，覆盖 Swagger 中的 23 个公开 API 路径，包含仅管理员可调用的账号创建接口。执行账号、题目和提交均使用本轮专用数据。结果记录到[执行记录](执行记录.csv)，请使用本文的 API 编号作为专项用例的执行明细。

- [Swagger UI](https://4173-agrazeq3vcccoxmmlcebyi7bpe.instabox.tech/swagger-ui/index.html)
- [导入 Postman 的 OpenAPI JSON](https://4173-agrazeq3vcccoxmmlcebyi7bpe.instabox.tech/v3/api-docs)

动态 Swagger 的响应列表可能不完整。例如，创建题目草稿在动态文档中列为 200，接口实现和发布契约规定返回 **201 和 Location**。表中的预期以接口实现和项目契约为准。观测到差异就登记实际结果并保留证据。[后端 API 参考](../api/backend-api-reference.md) · [核心契约](../../contracts/oj-core.openapi.json) · [发布契约](../../contracts/oj-publication-sandbox.openapi.yaml)

## 导入已生成的集合

扩展用例使用 [V5.0 导入包](postman/OJ-Postman-Import-v5.0.zip)，并可使用 Newman 生成逐条结果清单。[扩展集合执行说明](postman/扩展集合执行说明.md)

在 Postman 中同时导入[接口测试集合](postman/oj.postman_collection.json)和[测试环境](postman/oj-test.postman_environment.json)，选择该环境。集合按顺序包含账号、题目、提交和收尾四个文件夹，含旧令牌失效及幂等检查。

登录和注册从选中的测试环境读取账号与密码，并按 JSON 编码。登录前清除同角色的旧令牌。运行集合时，缺少有效凭据或前置请求产生的令牌、题号、版本、提交号会跳过相关请求，Postman Console 记录 `BLOCKED` 及缺少的变量名。

开始前填写两个尚未注册的合成账号和一个已开通权限的测试管理员。整组重跑时换用新普通账号，或对已注册账号跳过两条首次注册请求（重复注册用例仍可执行）。环境文件中的凭据默认留空。判题样例采用 Java 求和源码，使用已启用 Java 的真实 Runner；查询状态请求验证响应契约，AC/WA/CE 终态可按第 4 节分别补验。收尾文件夹会下架本轮生成的题目并注销用户 A，需在补验完成后执行。

需要随 OpenAPI 重新生成时，在项目根目录用 Node.js 运行以下命令。将基础集合对应的 22 路径 OpenAPI JSON 保存为 `openapi.json`，`<测试入口>` 替换为不带路径的测试站点根地址。当前 Swagger 多出的管理员创建账号由 API-U08 单独验收。临时目录只安装生成工具。以下示例使用 Bash。

```bash
tools_dir=$(mktemp -d)
npm install --prefix "$tools_dir" openapi-to-postmanv2@6.4.5 postman-collection@5.3.1
NODE_PATH="$tools_dir/node_modules" node scripts/generate-postman.cjs openapi.json 'docs/下一阶段测试/postman' '<测试入口>'
```

## 1. Postman 环境

导入 OpenAPI 后，在 Postman 创建测试环境。请求地址统一写成 `{{baseUrl}}/api/...`，用当前预览的 HTTPS 根地址作为 `baseUrl`。Swagger 生成的服务器地址可能指向云端回环地址，导入后检查每条请求使用的 Host。

| 变量 | 初值或来源 |
| --- | --- |
| `baseUrl` | `https://4173-agrazeq3vcccoxmmlcebyi7bpe.instabox.tech` |
| `accountA`、`accountB`、`accountAdmin` | 本轮的两个普通账号和一个已开通权限的测试管理员 |
| `passwordA`、`passwordB`、`passwordAdmin` | 对应账号的本地凭据 |
| `tokenA`、`tokenB`、`tokenAdmin` | 对应登录响应的 `data.token` |
| `userIdA` | 用户 A 的 `GET /api/user/current` 响应中的 `data.id` |
| `questionId`、`draftVersion`、`publicationVersion` | 创建草稿后取值。保存题面或用例后更新草稿版本，发布或下架后更新发布版本 |
| `language` | 从语言目录选择已启用项。下面的示例使用 `java` |
| `idempotencyKey`、`submitId` | 每个新提交使用新键，重放固定用原键。受理后保存字符串 `data.submitId` |

注册和登录选 **No Auth**。其余请求在 Authorization 中选 **Bearer Token**，填入对应角色变量。若导入结果同时添加了手写 `Authorization` 请求头，停用重复头。JSON 请求选 Body → raw → JSON。令牌和密码在本地使用，截图和导出记录中脱敏。

**执行顺序**。先注册、登录、验证当前用户，再创建题目、更新草稿、上传用例、发布。接着查看语言目录并提交，按 Location 查询到终态。最后验证权限、幂等冲突及下架，退出登录放到最后。边界和失败分支用独立请求重复执行。

## 2. 用户与权限

| 编号 | 请求 | 角色和输入 | 预期与核对点 |
| --- | --- | --- | --- |
| API-U01 | `POST /api/user/register` | 访客，注册新 A 或 B。用原账号重复一次 | 首次 200；重复 409，原因 `ACCOUNT_EXISTS` |
| API-U02 | `POST /api/user/login` | 访客，分别使用 A、B、管理员的有效凭据。用格式合法的错误密码验证反例 | 有效登录 200，`data.token` 非空；错误密码 401；小于 3 字符的账号返回 400 |
| API-U03 | `GET /api/user/current` | A；再移除 Authorization | 200，记录 `data.id`；无令牌 401 |
| API-U04 | `GET /api/user/{{userIdA}}` | B | 200，含公开昵称，无密码摘要或账号私有字段 |
| API-U05 | `PUT /api/user/profile` | A，提交 `{"userName":"测试昵称","userProfile":"Postman 测试"}`；另测空白昵称 | 200 后重查当前用户核对昵称；空白昵称 400 |
| API-U06 | `GET /api/user/list?current=1&pageSize=20` | 管理员；再换成 A | 管理员 200，有分页记录；A 返回 403 |
| API-U07 | `POST /api/user/logout` | A，其他用例完成后执行 | 200；再用原令牌查询当前用户返回 401 |
| API-U08 | `POST /api/user/admin/register` | 已有测试管理员，使用新账号和普通注册字段；分别验证无令牌、普通用户令牌 | 201，角色为 `admin`，Location 指向新用户；无令牌 401，普通用户 403，重复账号 409。此项单独执行。 |

注册体是在登录体的基础上增加可选的 `userName`。登录示例：

```json
{"userAccount":"{{accountA}}","userPassword":"{{passwordA}}"}
```

## 3. 题目与发布

| 编号 | 请求 | 角色和输入 | 预期与核对点 |
| --- | --- | --- | --- |
| API-Q01 | `POST /api/question` | 管理员，使用新标题和创建请求体 | 201。Location 指向管理员草稿；保存 `data.questionId`、草稿和发布版本 |
| API-Q02 | `GET /api/question/admin/list?current=1&pageSize=20` | 管理员；再换成 A | 管理员 200，按需翻页找到测试草稿；A 返回 403 |
| API-Q03 | `GET /api/question/admin/{{questionId}}/draft?includeCases=true` | 管理员 | 200，核对最近版本。上传后可对照用例顺序及预期输出 |
| API-Q04 | `PUT /api/question/{{questionId}}/draft` | 管理员，创建请求体增加 `expectedDraftVersion`，修改标题；成功后用旧版本重发 | 首次 200，更新草稿版本；旧版本请求返回 409 |
| API-Q05 | `PUT /api/question/{{questionId}}/draft/cases` | 管理员，使用最新草稿版本。另测空用例数组 | 有效请求 200，保存新 `draftVersion`，核对 `caseCount`；空数组 400 |
| API-Q06 | `POST /api/question/{{questionId}}/publish` | 管理员，带最新草稿和发布版本。保留原请求体以便重放 | 200，状态为 `PUBLISHED`，保存新发布版本；重放返回相同 `publishedRevisionId` |
| API-Q07 | `GET /api/question/list?tag=qa-postman&current=1&pageSize=20` | A；再测 `pageSize=101` | 200，已发布题目可按标签找到，列表无用例正文；超限分页 400 |
| API-Q08 | `GET /api/question/{{questionId}}` | A，分别在发布前和发布后请求 | 发布前 404。发布后 200，题面来自发布快照，无隐藏用例 |
| API-Q09 | `POST /api/question/{{questionId}}/offline` | 管理员，使用当前发布版本；在完成提交后执行 | 200，状态为 `OFFLINE`。公开详情 404，原提交仍可查 |

创建草稿请求体：

```json
{"title":"Postman QA 求和","content":"读取两个整数并输出它们的和。","tags":["qa-postman"],"difficulty":0}
```

上传用例请求体。直接在 Postman 替换变量，版本字段应展开为数字：

```text
{"expectedDraftVersion":{{draftVersion}},"timeLimitMs":1000,"memoryLimitKiB":65536,"cases":[{"input":"1 2\n","expectedOutput":"3"}]}
```

发布请求体为 `{"expectedDraftVersion":{{draftVersion}},"expectedPublicationVersion":{{publicationVersion}}}`。下架请求只传 `expectedPublicationVersion`。

## 4. 提交与结果

| 编号 | 请求 | 角色和输入 | 预期与核对点 |
| --- | --- | --- | --- |
| API-J01 | `GET /api/judge/languages` | A | 200，`Cache-Control: no-store`。使用返回数组中的语言编码；选定语言不在目录中时，记录对应判题用例阻塞 |
| API-J02 | `POST /api/judge/submit` | A，已发布题目、已启用语言，请求头 `Idempotency-Key: {{idempotencyKey}}` | 202，`Location` 为 `/api/judge/status/{submitId}`。同键同体返回原 ID；同键改源码 409，原因 `IDEMPOTENCY_KEY_REUSED`。另用新键提交空白源码，返回 400 |
| API-J03 | `GET /api/judge/status/{{submitId}}` | A；再换 B | A 返回 200，排队或判题中 `judgeInfo` 为 null，终态核对结果；B 返回 404 |
| API-J04 | `GET /api/judge/detail/{{submitId}}` | A 或管理员；再换 B | 本人或管理员 200，核对题号、语言、终态及 UTC 提交时间；B 返回 404 |
| API-J05 | `GET /api/judge/list?questionId={{questionId}}&current=1&pageSize=20` | A | 200，在本人列表中可查到本轮提交 |
| API-J06 | `GET /api/judge/list/all?questionId={{questionId}}&current=1&pageSize=20` | 管理员；再换 A | 管理员 200，可以查到该题的全站提交；A 返回 403 |

真实 Java Runner 的提交示例。若运行模式为可信夹具，使用[冒烟脚本](../../scripts/smoke-backend.py)中对应的固定源码与用例配置。先确认环境类型，再记录判题结果。

```json
{"questionId":"{{questionId}}","language":"java","code":"public class Main { public static void main(String[] args) { var in = new java.util.Scanner(System.in); System.out.println(in.nextInt() + in.nextInt()); } }"}
```

真实 Runner 上用新键分别提交正确源码、把输出改为 `0` 的源码、删除最后一个右大括号的源码，期望终态依次为 `ACCEPTED`、`WRONG_ANSWER`、`COMPILE_ERROR`。`202` 只表示受理。查询遇到 `Retry-After` 时等待该响应头指定的时间再继续。题目下架后，另用新键提交有效源码，预期 404。

登录 A 后可在 Postman 的响应脚本中保存令牌，避免手动复制：

```javascript
pm.test("登录返回 200", () => pm.response.to.have.status(200));
if (pm.response.code === 200) {
  const token = pm.response.json().data.token;
  pm.expect(token).to.be.a("string").and.not.empty;
  pm.environment.set("tokenA", token);
}
```

## 5. 执行记录与范围

每次请求按编号、参数与角色单独记录实际状态、关键字段、结论和证据。使用 `X-Trace-Id`、题号和提交编号辅助定位。示例格式为 `API-J02 / 同键改源码 / 用户 A / HTTP 409 / IDEMPOTENCY_KEY_REUSED / 通过`，示例不代表实际执行结果。

账号、题目、提交和判题场景分别关联专项用例的 LOGIN、QUESTION、SUBMIT、JUDGE 编号。消息是否重复消费、沙箱隔离及性能需要按专项方案另取证。[专项测试用例](专项测试用例.md) · [执行手册](测试执行手册.md)

## 公网执行结果

2026-11-25 的公网 4173 批次已登记。首个失败发生在管理员登录，依赖管理员或前序题目和提交数据的用例需复测。[批次分析](postman/扩展集合执行说明.md#公网-4173-批次执行结果) · [逐条结果 CSV](postman/OJ-Postman-Public-Run-20261125.csv)
