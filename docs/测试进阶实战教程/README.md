# OJ v1.9.0 软件测试进阶实战教程

本套教程针对 **OJ v1.9.0 在线判题系统** 设计，目标是把项目的测试工作从“功能点测 + Postman 集合”升级为覆盖 **复杂业务建模、分层接口自动化、契约模糊测试、沙箱与接口安全攻防、真实性能压测闭环、代码覆盖率门禁与 CI 持续测试** 的完整测试工程体系。

---

## 一、学习与实战路线图

| 阶段 | 教程文档 | 核心技能关键词 | 必须产出的可验证成果 |
| --- | --- | --- | --- |
| **前置模块** | [00-定时竞赛与实时排行榜功能设计及测试规格.md](00-定时竞赛与实时排行榜功能设计及测试规格.md) | 状态机、时间窗口、ICPC 计分罚时、封榜/解榜数据隔离 | 竞赛功能需求规格、DB 迁移设计、API 契约与 24 条核心测试点 |
| **第一步** | [01-Pytest-Allure-MySQL自动化与Schemathesis契约Fuzzing教程.md](01-Pytest-Allure-MySQL自动化与Schemathesis契约Fuzzing教程.md) | Pytest、Allure、YAML 数据驱动、PyMySQL 落库校验、Schemathesis Fuzzing | 分层自动化代码仓库、Allure HTML 报告、Fuzzing 真实缺陷列表 |
| **第二步** | [02-Docker沙箱安全与OWASP接口安全专项测试教程.md](02-Docker沙箱安全与OWASP接口安全专项测试教程.md) | Docker cgroup 隔离、资源炸弹、逃逸探测、IDOR 越权、JWT/XSS/SQLi | 多语言攻击样例库、安全专项测试报告、安全缺陷修复与复测记录 |
| **第三步** | [03-k6真实压测闭环与性能瓶颈定位教程.md](03-k6真实压测闭环与性能瓶颈定位教程.md) | k6 阶梯/突发/长稳压测、背压 503、JVM/MySQL/队列监控、瓶颈调优 | 压测脚本、性能拐点曲线、优化前后量化对比报告 |
| **第四步** | [04-JaCoCo覆盖率-全链路Playwright-CI流水线教程.md](04-JaCoCo覆盖率-全链路Playwright-CI流水线教程.md) | JaCoCo 行/分支覆盖率门禁、去 Mock 全链路 Playwright、GitHub Actions | 覆盖率报告、真实前后端 E2E 冒烟套件、可运行 CI 流水线 |
| **总结归档** | [全量测试执行与验收记录报告.md](全量测试执行与验收记录报告.md) · [性能测试报告.md](性能测试报告.md) | 覆盖率明细、红队攻防证据、契约 Fuzzing、真实缺陷闭环、一键复跑 | 汇总 8 大测试维度实测指标、缺陷修复闭环与归档报告索引 |

---

## 二、环境前置检查

在开始任一阶段练习前，请先确认本地具备以下基础环境（与项目基线一致）：

```bash
java -version        # Java 21
node -v              # Node.js 24
python3 --version    # Python 3.11+
mysql --version      # MySQL 8.4（或 Docker 启动 MySQL 8.4）
docker --version     # 第二步沙箱测试 & 隔离 MySQL 必需
k6 version           # 第三步性能压测必需
```

### 常用本地服务启动方式

1. **启动数据库**（参考 `deploy/README.md`）：
   - 三库名称分别为：`oj_user`、`oj_question`、`oj_judge`。
2. **启动后端**（默认端口 `127.0.0.1:8100`）：
   - Linux：`bash scripts/start-local-backend.sh`
   - Windows PowerShell：`./scripts/start-local-backend.ps1`
   - 隔离压测或测试可按需传入 `OJ_SANDBOX_FIXTURES=true`（夹具模式）或配置 `OJ_SANDBOX_URL`（真实 Docker 沙箱）。
3. **启动前端预览**（默认端口 `127.0.0.1:4173`）：
   ```bash
   cd frontend && npm run build && npm run preview -- --host 127.0.0.1 --port 4173 --strictPort
   ```

---

## 三、每一步的“简历含金量”自检标准

完成每个阶段后，对照下面标准检查你的交付物是否经得起面试官追问：

- **不要只写“用过工具”**：每个阶段必须留下**真实执行记录、量化数据、真实发现的缺陷或瓶颈根因**。
- **所有结论必须可复现**：脚本、YAML 用例、SQL 校验语句、压测命令与报告统一归档在仓库中，随时可一键重跑。
- **业务与工程结合**：新增的「定时竞赛 & 实时排行榜（封榜/解榜）」会贯穿第 1～4 步，成为接口并发、越权安全、热点压测和全链路 E2E 的核心靶场。
