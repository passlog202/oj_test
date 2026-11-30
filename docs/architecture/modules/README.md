# 在线判题系统（OJ）· 功能模块级交互架构图

> 基线 v1.9.0　生成日期 2026-11-24（按当前工作树重建，含注册与账户页面）　Archify 3.3.0（native / showcase）

这组页面把运行时架构进一步拆到**功能模块**层级：每个节点对应真实的类、端点、数据表或执行阶段，
可从总览逐层下钻，并在每个子图中用语义护照查看说明。

## 入口

打开 [index.html](index.html) 开始浏览。

![功能模块总览](index-preview.png)

## 页面与下钻关系

| 页面 | 内容 | 从总览下钻节点 |
| --- | --- | --- |
| `index.html` | 功能模块总览：八大模块 + 三类存储 + 主链路 | — |
| `module-auth.html` | 认证与会话：`UserController`、RS256/JTI、Redis 撤销与限流、`oj_user.user`；前端含登录/注册/资料/用户列表页 | 认证与会话 |
| `module-questions.html` | 题库浏览与发布：公开/管理/内部端点、草稿/发布版本、`CaseStore`、`QuestionPort` | 题库与发布 |
| `module-submission.html` | 提交受理：幂等键与请求哈希、`insert` + Outbox 同事务、状态查询 | 提交受理 |
| `module-judging.html` | 调度与裁决：租约、队列模式、重试代次、`JudgingRules`、条件回写 | 判题调度与裁决 |
| `module-sandbox.html` | 沙箱执行：HMAC、Docker 隔离参数、编译/运行、限额与回收 | 沙箱执行 |
| `module-frontend.html` | 前端功能：路由、页面（含注册/资料/用户列表/全站提交）、API 模块、提交/轮询组合式函数、状态组件 | Vue 3 页面 |
| `sequence-submit-judge.html` | 端到端时序：从 `POST /submit` 到终态回写与状态轮询 | 提交受理 / 判题调度（第二个下钻项） |

## 交互说明

- 单击带下钻标记的节点 → 打开语义护照，列出该节点的子图。
- `Ctrl + 单击` 或双击节点 → 直接打开护照中的第一个子图。
- 子图左上角的「返回上一级」可回到 `index.html`。
- 每张图都支持主题切换、缩放、节点查找、路径/透镜视图与导出。

## 证据说明

节点标签来自实际源码与迁移：`oj-backend/src/main/java/com/oj/**`、
`oj-{user,question,judge}-service/src/main/resources/db/migration/`、
`oj-code-sandbox/runner.py`、`deploy/`、`frontend/src/`。
当前工作区没有 `.git`，Archify 无法把来源固定到提交号，因此未在 HTML 内嵌源码链接；
候选 JSON 在 `.archify/architecture-modules-20261124/`，初始化 Git 后可补 `sources` 与
`meta.repository` 再重跑，生成带来源面板的版本。

## 重新生成

```powershell
$node = 'F:\coding\tools\oj-architecture\codegraph-runtime\node_modules\@colbymchenry\codegraph-win32-x64\node.exe'
$cli  = 'C:\Users\19471\.agents\skills\archify\bin\archify.mjs'
node .archify/architecture-modules-20261124/build.mjs
& $node $cli finalize architecture .archify/architecture-modules-20261124/index.candidate.json docs/architecture/modules/index.html --quality showcase --json
# 其余页面同理；sequence-submit-judge 使用 finalize sequence
```
