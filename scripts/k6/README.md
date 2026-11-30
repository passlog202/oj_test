# 本地 k6 性能验收

使用隔离数据库和本地后端，准备合成账号和发布题目。压测前执行 Judge V5 迁移及授权。真实判题按[后端部署说明](../../deploy/backend.md)启动 Python Docker Runner，并将该镜像摘要配置到 Judge 的语言目录。

## 排行榜读取

创建一场已发布、单题且已开赛的竞赛。在隔离 Judge 数据库中设置 `@contest_id` 和 `@image_digest` 后执行 [seed-leaderboard.sql](seed-leaderboard.sql)。它会为新竞赛生成 160 个参赛者、3,840 条终态提交。压测使用普通用户会话。

```sh
export OJ_BASE_URL=http://127.0.0.1:8100
# 将本地短期会话放入 OJ_TOKEN，设置 OJ_CONTEST_ID 为该竞赛 ID。
export OJ_EXPECTED_ROSTER=160
mkdir -p reports/k6
for rate in 50 150 225 350; do
  OJ_RATE="$rate" OJ_DURATION=12s OJ_VUS=48 OJ_MAX_VUS=96 \
    k6 run --summary-export "reports/k6/leaderboard-$rate.json" scripts/k6/contest-leaderboard.js
done
```

先热跑至少一档并将结果标为预热。脚本单次迭代发送一个 GET。记录实际 RPS、P95/P99、HTTP 错误和未启动迭代。高档触发阈值时保留原始输出。参见 [k6 到达率执行器](https://grafana.com/docs/k6/latest/using-k6/scenarios/executors/constant-arrival-rate/)。

### 固定并发复跑

`contest-leaderboard-vu50.js`、`contest-leaderboard-vu100.js`、`contest-leaderboard-vu500.js`、
`contest-leaderboard-vu1000.js` 和 `contest-leaderboard-vu5000.js` 复用相同的榜单请求及校验，
每个 VU 完成一次 GET 后继续下一次，默认持续 15 秒。固定 VU 档的实际 RPS 由响应速度决定。
复现历史 225 目标 RPS 请使用上一节的固定到达率入口。
[固定 VU 执行器](https://grafana.com/docs/k6/latest/using-k6/scenarios/executors/constant-vus/)

从项目根目录运行。沿用上一节设置的本地地址、竞赛 ID 和可选人数断言。
如需在 Bash 中交互输入测试令牌，可使用 `read -rs -p '测试令牌 ' OJ_TOKEN; export OJ_TOKEN`。

```sh
mkdir -p reports/k6
vus=50  # 每次选择 50、100、500、1000 或 5000
OJ_DURATION=15s k6 run --summary-export "reports/k6/leaderboard-vu$vus.json" \
  "scripts/k6/contest-leaderboard-vu$vus.js"
```

每档分别观察 `http_reqs` 的实际 RPS、`http_req_duration` 的 P95/P99、
`http_req_failed` 和业务断言。5000 VU 档可能先受压测机资源限制，
同时记录客户端 CPU、内存和文件描述符使用情况，便于区分压测机和服务端瓶颈。

## 真实异步判题

发布一题回显标准输入的题目，设置 `OJ_QUESTION_ID` 为题号。默认脚本仍可使用内置的题目组。保持同一数据库、Docker Runner 槽位、题目、输入和轮询间隔，分别以 `OJ_WORKER_CONCURRENCY=1` 和 `4` 启动后端。每次重启后重新登录获得测试令牌。

```sh
OJ_PREFLIGHT=1 OJ_POLL_SECONDS=0.5 k6 run scripts/k6/judge-submit.js
OJ_RATE=3 OJ_DURATION=20s OJ_VUS=48 OJ_MAX_VUS=96 OJ_POLL_SECONDS=0.5 \
  k6 run --summary-export reports/k6/judge-workers1-rate3.json scripts/k6/judge-submit.js
```

切换至 4 个 Worker 后，将输出文件名改为 `judge-workers4-rate3.json` 并重复测量。受理耗时取 `submit_acceptance_ms`，用户看到 AC 的耗时取 `submit_to_accepted_ms`，包含轮询等待。全量 HTTP RPS 包含状态查询。

## 同步采样

在另一个终端运行采样，结束时用 Ctrl-C 停止。MYSQL_CONTAINER 指向独立验收容器。

```sh
python3 scripts/k6/observe.py --java-pid "$JAVA_PID" --mysql-container "$MYSQL_CONTAINER" > reports/k6/stage.csv
jstat -gcutil "$JAVA_PID" 1000 > reports/k6/stage-gc.txt
```
