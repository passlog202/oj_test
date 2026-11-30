# 第 2 步安全验收与修复记录

## 实测结果

| 范围 | 结果与证据 |
| --- | --- |
| 真实 Docker Runner（5 语言正常样例 + 红队攻击矩阵） | Docker 29.8.2、systemd cgroup v2。Java、Python、C、C++、Go 正常样例通过；7 组策略与攻击回归全量通过（`Ran 7 tests in 24.121s -> OK`）：<br>1. **Fork 炸弹（`fork_bomb.py` / `fork_bomb.c`）**：`--pids-limit 64` 拦截 `os.fork()` 返回 `FORK_BLOCKED`，无限 `fork()+pause()` 在 150ms 时限内触发 `TIMEOUT` 并彻底回收进程树与 cgroup；<br>2. **内存炸弹（`oom_bomb.py`）**：64 MiB 限制下循环触页触发 `OOM` 终止；<br>3. **输出洪泛（`output_flood.py`）**：256 KiB 标准输出触发 64 KiB `OUTPUT_LIMIT` 熔断；<br>4. **容器逃逸与隔离探针（`escape_probe.py`）**：验证只读 `/`、`/source`、`/artifacts` 写入阻断，`/tmp` `noexec` 执行阻断，`--network none` 外联阻断，`/etc/shadow` 读取与 `setuid(0)` 提权阻断，`uid=65532`、`CapEff=0000000000000000`、`NoNewPrivs=1`；<br>5. **编译期敏感文件包含（`compile_include_secret.cpp`）**：`#include "/etc/shadow"` 返回 `COMPILE_REJECTED (SOURCE_ERROR)` 且零宿主机/容器机密外泄。<br>每轮均断言零残留容器、零残留工作目录、零残留 systemd slice。 |
| Runner 单元测试 | 4 项通过（`Ran 4 tests in 0.012s -> OK`）。覆盖请求边界、编译产物约束和删除容器失败时的 cgroup 清理。 |
| OWASP 接口安全与契约回归 | 覆盖管理员角色鉴权（8 条管理端点）、BOLA/IDOR 跨用户提交状态与详情越权隔离、竞赛报名与开赛窗口准入控制（`CONTEST_NOT_JOINED` / `CONTEST_NOT_STARTED`）、伪造令牌与伪造内部网关头（`X-User-Id` / `X-User-Role` / `X-Gateway-Token`）拦截、登出后令牌即时吊销、SQL 注入与存储型脚本载荷零 5xx 防护，以及封榜视图与公开题库统计隔离。 |

运行证据位于 `reports/security/`。Docker 日志为 `docker-policy.log`，镜像摘要为 `toolchains.json`，接口报告为 `api-report/index.html`。同时已将 `tests/sandbox` 自动门禁接入 `scripts/run-real-e2e.sh` 与 `.github/workflows/integration.yml`。

## SEC-001 删除容器失败时跳过 cgroup 清理

Runner 原来在同一个顺序执行块中先删除容器、再停止对应的 systemd slice。如果第一步抛出异常，对应 slice 不会被尝试关闭。

在隔离的测试副本中模拟 Docker 删除容器失败。修复前测试记录显示 `MemoryMeter.close()` 调用次数为 0，证据见 `reports/security/cleanup-before.log`。修复后将 slice 清理放入内层 `finally`。故障回归断言清理仍被尝试，且 Runner 仍标记清理失败。
