# Docker 沙箱与接口安全回归

Docker 验收以固定摘要加载镜像，执行受信任的 Java、Python、C、C++ 和 Go 样例。每种语言执行两个输入，核对输出、退出码、内存峰值和清理结果。另用 1 秒睡眠程序验证 100 毫秒运行上限。Docker 配置断言覆盖网络隔离、非 root、能力集、禁止权限提升、只读根文件系统、CPU、内存、交换空间、PID 上限、临时目录和只读挂载。

## 本地执行

使用专用 Linux Docker 执行节点和 systemd cgroup v2。启动前编译可信启动器，并将所用镜像提前加载到本机。镜像配置使用与 Runner 相同的 JSON 格式，键是语言代码，值是固定镜像摘要组成的数组。平台配置及镜像构建见[后端部署说明](../../deploy/backend.md)。

```sh
python3 -m unittest discover -s oj-code-sandbox -v
export OJ_SANDBOX_POLICY_IMAGES=/absolute/path/images.json
export OJ_SANDBOX_POLICY_LAUNCHER=/absolute/path/oj-sandbox-launcher
python3 -m unittest discover -s tests/sandbox -v
```

执行账号需要访问本机 Docker 和管理测试用的临时 systemd slice。测试 Worker ID 每次随机生成，清理检查按本次 Worker 标签和 slice 前缀定位。

接口专项沿用[接口验收环境](../api/README.md)，使用合成账号和 MySQL 只读账号。运行：

```sh
python -m pytest tests/api -m security --alluredir reports/security/api-results
```

[验收报告与修复记录](REPORT.md)
