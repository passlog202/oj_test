# 在线判题系统（OJ v1.9.0）

高性能、高安全隔离的全栈在线判题与定时竞赛系统，支持 **C / C++ / Go / Java / Python** 五语言实时判题、**SSE 实时进度推送**、**定时竞赛与封榜/解榜排行榜**，以及基于 **IOI `isolate` + cgroup v2** 与 **Nginx `auth_request` 微缓存** 的生产级性能优化体系。

---

## 核心架构与特性

| 层级 | 技术栈与关键能力 |
| :--- | :--- |
| **前端** (`frontend/`) | Vue 3 + TypeScript + Vite + Naive UI + Pinia + Monaco Editor + KaTeX；注册直签 Token 免二次登录；SSE 实时判题进度订阅（异常自动降级长轮询） |
| **网关与缓存** | Nginx 反向代理：`auth_request` 鉴权前置 + 2s 微缓存（题库列表 / 竞赛排行榜）+ SSE 无缓冲透传；公网屏蔽 `/actuator` 与 `/swagger-ui` |
| **后端** (`oj-backend/`) | Java 21 + Spring Boot 4 + 虚拟线程 + HikariCP + Flyway；题库热页与排行榜 `byte[]` 预序列化单飞缓存；多沙箱节点故障转移（`OJ_SANDBOX_URLS`） |
| **判题沙箱** (`oj-code-sandbox/`) | 双引擎支持：**IOI `isolate 2.7`（cgroup v2 + seccomp + overlayfs）** 轻量沙箱（毫秒级，默认生产）与 **Docker Engine Unix Socket** 零 CLI 沙箱 |
| **数据与中间件** | MySQL 8.4（三库隔离：`oj_user` / `oj_question` / `oj_judge` + 覆盖索引）+ Redis（会话/分布式缓存）+ RabbitMQ（分布式判题队列） |

---

## 目录导航

```text
.
├── oj-backend/                 # Spring Boot 后端（用户、题库、判题、竞赛、SSE）
├── oj-code-sandbox/            # 代码执行沙箱（isolate 轻量引擎 + Docker 引擎 + 边界测试）
├── frontend/                   # Vue 3 + TypeScript 前端工程与 Vitest/Playwright 测试
├── contracts/                  # OpenAPI 3 契约定义（oj-core.openapi.json 等）
├── deploy/                     # 部署手册、systemd/Docker 配置与环境变量模板
├── docs/                       # 架构文档、API 手册、测试计划与性能测试报告
├── scripts/                    # k6 压测脚本、Swagger 预览与辅助工具
├── tests/                      # 沙箱安全策略与接口专项测试
└── AGENTS.md                   # 开发规范与自动化验收标准
```

---

## 快速开发与验证

### 1. 后端编译与全量验证（Checkstyle + JUnit + JaCoCo）
```bash
. .local/env.sh && mvn -B verify
```

### 2. 代码沙箱单元测试与 `isolate` 边界验证
```bash
# 基础边界单测
python3 -m unittest discover -s oj-code-sandbox -v

# IOI isolate 五语言与 TIMEOUT/OOM/OUTPUT_LIMIT 实机边界测试（需 root）
sudo env JAVA_HOME="$JAVA_HOME" python3 -m unittest discover -s oj-code-sandbox -p "test_isolate_runner.py" -v
```

### 3. 前端校验、类型生成与单测
```bash
cd frontend
npm run generate:api            # 从 contracts/oj-core.openapi.json 同步 TS 类型
npm run lint && npm run format:check && npm run build && npm test
```

---

## Swagger 与 OpenAPI 契约

- **权威契约文件**：[contracts/oj-core.openapi.json](contracts/oj-core.openapi.json)（已同步 `/api/user/register` 直签 Token 响应与 `/api/judge/progress/{id}/stream` SSE 接口）
- **后端实时 OpenAPI / Swagger UI**（仅内网/本机可访问，公网 80 端口已屏蔽返回 404）：
  - OpenAPI JSON：`http://127.0.0.1:18100/v3/api-docs`
  - Swagger UI：`http://127.0.0.1:18100/swagger-ui/index.html`

---

## 最新性能实测摘要（4 vCPU / 15 GiB 单机）

- **高并发读压测（50 ~ 5000 VU）**：
  - 题库列表峰值 **11,856 RPS**（50 VU，P95 `11.4ms`），5000 VU 下仍稳态 **8,869 RPS**（错误率 **0.00%**）
  - 竞赛排行榜峰值 **10,229 RPS**（100 VU，P95 `26.8ms`），5000 VU 下稳态 **8,341 RPS**（错误率 **0.00%**）
- **50 并发完整用户体验旅程（注册 → 登录 → 题库 → 选题 → 思考 120s → 提交 → SSE 判题 → 查结果）**：
  - **50/50 全流程 100% 通过、50/50 真实沙箱判题 `ACCEPTED`**
  - 50 并发集中交卷在 4 槽位 `isolate` 沙箱下 **`1.94s` 全部判完**（瞬时 **~25.8 份/秒**）

详细数据见 [docs/测试进阶实战教程/性能测试报告.md](docs/测试进阶实战教程/性能测试报告.md)。

---

## 核心文档索引

- **架构与设计**：[在线判题系统（OJ）-架构设计框架.md](在线判题系统（OJ）-架构设计框架.md) · [前端架构设计.md](前端架构设计.md) · [docs/architecture/README.md](docs/architecture/README.md)
- **接口与契约**：[docs/api/backend-api-reference.md](docs/api/backend-api-reference.md) · [contracts/oj-core.openapi.json](contracts/oj-core.openapi.json)
- **部署与运维**：[deploy/服务器部署手册.md](deploy/服务器部署手册.md) · [deploy/backend.md](deploy/backend.md) · [deploy/README.md](deploy/README.md)
- **测试与性能**：[docs/测试进阶实战教程/性能测试报告.md](docs/测试进阶实战教程/性能测试报告.md) · [docs/测试进阶实战教程/全量测试执行与验收记录报告.md](docs/测试进阶实战教程/全量测试执行与验收记录报告.md) · [docs/测试进阶实战教程/README.md](docs/测试进阶实战教程/README.md)
