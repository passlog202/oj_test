# 第四步：JaCoCo 代码覆盖率门禁 + 真实全链路 Playwright E2E + GitHub Actions CI 流水线实战教程

> **阶段目标**：把前面产出的单测、接口自动化、真实端到端测试全部纳入自动化质量防线——**用 JaCoCo 量化代码覆盖率并发现漏测分支，用去 Mock 的真实 Playwright 跑通端到端主链路，用 GitHub Actions 实现每次提交自动回归与报告归档**。

---

## 已接入的持续验证

- 后端模块的 JaCoCo 在 Maven `verify` 阶段生成 HTML 和 XML，并对全模块执行 **行覆盖率 28%、分支覆盖率 25%** 的最低门槛。当前基线为 28.33% 和 25.27%。以现有测试实测值设置门槛，完整复验使用 `sh mvnw clean verify`。
- [真实集成入口](../../scripts/run-real-e2e.sh) 启动独立 MySQL、执行 Flyway 迁移并启动 Spring Boot 和真实 Docker Python Runner。Pytest 执行接口及数据库对账，Playwright 通过真实浏览器走建赛、发布、报名、提交、封榜和解榜。
- [后端工作流](../../.github/workflows/backend.yml) 归档 JaCoCo 报告。[集成工作流](../../.github/workflows/integration.yml) 归档 Allure、Playwright 与运行日志。现有前端快速 E2E 保持独立运行。

在具备 Java 21、Node.js 24、Python 3.13、Docker Compose 和 systemd cgroup v2 的专用 Linux 环境中运行。运行账号需要访问 Docker 并能通过本机 `sudo -n` 管理临时 Runner。

```sh
sh mvnw clean verify
npm --prefix frontend ci
npm --prefix frontend run build
(cd frontend && npx playwright install --with-deps chromium)
python3 -m pip install -r tests/api/requirements.txt
bash scripts/run-real-e2e.sh
allure generate reports/integration/allure-results --clean --single-file -o reports/integration/allure-report
```

默认仅使用本机回环端口 13377、18177、18190、4174，分别可用 `OJ_E2E_MYSQL_PORT`、`OJ_E2E_API_PORT`、`OJ_E2E_SANDBOX_PORT`、`OJ_E2E_WEB_PORT` 覆盖。Python 虚拟环境可通过 `OJ_E2E_PYTHON` 指定解释器。设置 `OJ_E2E_BIND_MYSQL=1` 可将临时数据库存储放在 `TMPDIR` 或 CI 的 `RUNNER_TEMP` 所在磁盘。脚本生成一次性凭据并清理临时服务。

本机报告路径为 `oj-backend/target/site/jacoco/index.html`、`reports/integration/allure-report/index.html` 和 `frontend/playwright-report/real/index.html`。

## 一、接入 JaCoCo 代码覆盖率统计与门禁

下面保留 JaCoCo 的接入示例。实际配置以 [后端 POM](../../oj-backend/pom.xml) 为准。

### 1. 在根目录 `pom.xml` 的 `<build><plugins>` 中添加 JaCoCo 插件

```xml
<plugin>
  <groupId>org.jacoco</groupId>
  <artifactId>jacoco-maven-plugin</artifactId>
  <version>0.8.12</version>
  <executions>
    <execution>
      <id>prepare-agent</id>
      <goals>
        <goal>prepare-agent</goal>
      </goals>
    </execution>
    <execution>
      <id>report</id>
      <phase>verify</phase>
      <goals>
        <goal>report</goal>
      </goals>
    </execution>
    <execution>
      <id>check-coverage</id>
      <phase>verify</phase>
      <goals>
        <goal>check</goal>
      </goals>
      <configuration>
        <rules>
          <rule>
            <element>BUNDLE</element>
            <limits>
              <limit>
                <counter>LINE</counter>
                <value>COVEREDRATIO</value>
                <!-- 起步先设为当前实测基线（如 0.35），补齐用例后逐步提升至 0.60+ -->
                <minimum>0.35</minimum>
              </limit>
            </limits>
          </rule>
        </rules>
      </configuration>
    </execution>
  </executions>
</plugin>
```

### 2. 运行覆盖率分析并开展“精准补测”练习

```bash
sh mvnw clean verify
# 打开生成的覆盖率报告
# 路径：oj-backend/target/site/jacoco/index.html
```

**高含金量练习动作（精准测试思维）**：
1. 打开 `oj-backend/target/site/jacoco/index.html`，按 **Missed Branches（未覆盖分支）** 从高到低排序；
2. 挑出 `UserController`、`QuestionService`、`JudgeWorker`（以及新增的 `ContestService`）中**红色未覆盖的异常分支**（如版本冲突、租约超时、边界拒绝）；
3. 针对这些红块补充单测或接口自动化用例，记录 **“补测前覆盖率 → 补测后覆盖率”** 的增长数据；
4. **进阶玩法（接口自动化统计后端覆盖率）**：启动 `oj-backend` 时挂载 `-javaagent:jacocoagent.jar=output=tcpserver,port=6300`，跑完第一步的 **Pytest 接口自动化全集** 后，用 `jacococli.jar dump` 导出**黑盒接口测试对后端代码的真实行/分支覆盖率**！这个点在面试中极度加分。

---

## 二、编写「去 Mock」的真实全链路 Playwright E2E 冒烟套件

目前 [`frontend/tests/e2e/`](file:///data/workspace/ojcode-v1.9.0-20261124/ojcode-v1.9.0-20261124/frontend/tests/e2e) 的用例通过 `page.route(...)` 拦截返回模拟 JSON，适合快速测前端交互，但无法发现前后端联调、CORS、代理转发、真实 Cookie/Token 与数据库持久化问题。

### 1. 新建独立的真实 E2E 配置（不破坏原有快速 Mock E2E）

创建 `frontend/playwright.real.config.ts`：

```ts
import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: './tests/e2e-real',
  timeout: 60_000,
  retries: process.env.CI ? 1 : 0,
  use: {
    baseURL: process.env.OJ_E2E_BASE_URL || 'http://127.0.0.1:4173',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
  },
  reporter: [
    ['list'],
    ['html', { outputFolder: 'playwright-real-report', open: 'never' }],
  ],
})
```

### 2. 编写核心全链路真实业务用例（`frontend/tests/e2e-real/full-journey.spec.ts`）

**禁止使用任何 `page.route` Mock**，全程走真实前端 → 后端 `8100` → 隔离 MySQL → 判题执行：

1. **管理员会话**：登录管理员账号 → 新建题目草稿 → 配置 2 组真实输入输出用例 → 发布题目，记下生成的真实 `questionId`；
2. **普通用户会话**（使用独立 `browser.newContext()` 隔离本地存储）：
   - 注册新用户并登录；
   - 进入题库搜索并打开刚才发布的题目；
   - 提交 **正确代码** → 观察前端真实轮询从 `PENDING`/`JUDGING` 自动变为 `ACCEPTED`；
   - 提交 **错误代码** → 观察前端变为 `WRONG_ANSWER`；
   - 打开「我的提交」列表并刷新页面，验证两条真实记录均持久化存在；
3. **（接入模块 0 后）竞赛全链路用例**：
   - 管理员建短时竞赛（含封榜时间）→ 选手报名提交 → 验证封榜标识生效 → 管理员点击解榜 → 选手刷新排行榜核对终榜排名与罚时。

### 3. 在 `frontend/package.json` 添加运行脚本

```json
"test:e2e:real": "playwright test -c playwright.real.config.ts"
```

本地运行命令（确保隔离 MySQL、后端 8100 与前端 4173 已启动）：
```bash
cd frontend
OJ_E2E_BASE_URL=http://127.0.0.1:4173 \
OJ_E2E_ADMIN_ACCOUNT=admin \
OJ_E2E_ADMIN_PASSWORD='<admin_pass>' \
  npm run test:e2e:real
```

---

## 三、搭建 GitHub Actions 完整持续测试流水线

在现有 [`backend.yml`](file:///data/workspace/ojcode-v1.9.0-20261124/ojcode-v1.9.0-20261124/.github/workflows/backend.yml) 和 [`frontend.yml`](file:///data/workspace/ojcode-v1.9.0-20261124/ojcode-v1.9.0-20261124/.github/workflows/frontend.yml) 基础上，新增 `.github/workflows/qa-full-pipeline.yml`，实现 **Push / PR / 每日定时（Nightly）** 自动跑全链路测试并归档报告：

```yaml
name: QA Full Integration & Automation Pipeline

on:
  pull_request:
  workflow_dispatch:
  schedule:
    - cron: '0 18 * * *'   # 每日定时回归（UTC 18:00 = 北京时间 02:00）

jobs:
  integration-qa:
    runs-on: ubuntu-latest
    services:
      mysql:
        image: mysql:8.4
        env:
          MYSQL_ROOT_PASSWORD: test_root_password
        ports:
          - 3306:3306
        options: >-
          --health-cmd="mysqladmin ping -h 127.0.0.1 -uroot -ptest_root_password"
          --health-interval=5s
          --health-timeout=5s
          --health-retries=15

    steps:
      - name: Checkout repository
        uses: actions/checkout@v4

      - name: Setup Java 21
        uses: actions/setup-java@v4
        with:
          distribution: temurin
          java-version: '21'
          cache: maven

      - name: Setup Node.js 24
        uses: actions/setup-node@v4
        with:
          node-version: '24'

      - name: Setup Python 3.12
        uses: actions/setup-python@v5
        with:
          python-version: '3.12'

      - name: 1. Build backend & enforce JaCoCo coverage gate
        run: sh mvnw --batch-mode verify

      - name: 2. Initialize isolated MySQL databases
        run: |
          mysql -h127.0.0.1 -uroot -ptest_root_password -e "
            CREATE DATABASE IF NOT EXISTS oj_user;
            CREATE DATABASE IF NOT EXISTS oj_question;
            CREATE DATABASE IF NOT EXISTS oj_judge;
          "

      - name: 3. Start oj-backend (fixtures mode) & wait for readiness
        env:
          OJ_DB_USER: root
          OJ_DB_PASSWORD: test_root_password
          OJ_SANDBOX_FIXTURES: 'true'
        run: |
          nohup java -jar oj-backend/target/oj-backend-*.jar > backend.log 2>&1 &
          for i in $(seq 1 40); do
            if curl -sf http://127.0.0.1:8100/actuator/health/readiness; then
              echo "Backend is ready!"
              exit 0
            fi
            sleep 2
          done
          cat backend.log
          exit 1

      - name: 4. Bootstrap first test admin
        run: python3 scripts/bootstrap-first-admin.py

      - name: 5. Run Pytest API & DB Reconciliation Suite (Allure)
        run: |
          pip install pytest requests pyyaml pymysql jsonschema allure-pytest
          pytest tests/api_automation/cases \
            --alluredir=reports/allure-results -v

      - name: 6. Build frontend & run real full-stack Playwright E2E
        working-directory: frontend
        run: |
          npm ci
          npm run build
          npx playwright install --with-deps chromium
          nohup npm run preview -- --host 127.0.0.1 --port 4173 --strictPort > preview.log 2>&1 &
          sleep 3
          npm run test:e2e:real

      - name: 7. Upload JaCoCo, Allure & Playwright artifacts
        if: always()
        uses: actions/upload-artifact@v4
        with:
          name: qa-test-reports
          path: |
            oj-backend/target/site/jacoco/
            reports/allure-results/
            frontend/playwright-real-report/
            backend.log
```

---

## 四、本阶段验收清单（完成后即可写进简历的硬核成果）

- [ ] `pom.xml` 成功接入 JaCoCo，留存“精准补测前 vs 补测后”的行/分支覆盖率截图与提升数据。
- [ ] 完成 `frontend/tests/e2e-real/` 真实前后端联调 E2E 冒烟用例，零 `page.route` Mock，失败自动留存 Trace/截图/录屏。
- [ ] `.github/workflows/qa-full-pipeline.yml` 在 GitHub Actions 跑出绿色通过记录，并能下载 `qa-test-reports` 压缩包（含 JaCoCo + Allure + Playwright 报告）。

---

## 五、全套练习完成后的「简历升级预期效果」

完成模块 0 + 第 1～4 步后，你的项目经历将从常规测试直接跃升为**高含金量测试工程实战**：
- **复杂业务**：定时竞赛状态机 + ICPC 计分罚时 + 封榜隔离侧信道校验；
- **接口自动化**：Python + Pytest + Allure + OpenAPI 契约 Fuzzing + MySQL 三表一致性直连校验；
- **安全专项**：Docker 沙箱 8 类资源/逃逸攻防 + OWASP API 安全；
- **性能工程**：k6 阶梯/突发背压/长稳压测 + JVM/MySQL 瓶颈定位 + 优化前后量化对比；
- **持续质量**：JaCoCo 覆盖率精准补测 + 去 Mock 全链路 Playwright + GitHub Actions 自动化门禁。
