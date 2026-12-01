# 后端分进程部署

## 本地联调

1. 安装 Java 21 与 Docker Compose v2。在根目录执行 `./mvnw.cmd verify`。
2. 将 `deploy/.backend.env.example` 复制为 `deploy/.backend.env`。填入固定摘要的 Java 21 运行镜像、Redis 8.x 和 RabbitMQ 4.4.x 镜像，分别配置独立随机凭据。可信夹具联调将 `OJ_SANDBOX_FIXTURES` 设为 `true`，数据库迁移完成后执行语言配置脚本并使用 `java --trusted-fixtures`。
3. 在 `deploy` 生成 RSA 私钥与公钥。私钥只挂到 User。Linux 上限制私钥读取权限，并授予容器运行 UID 65532 读取权限。

```sh
openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:3072 -out jwt-private.pem
openssl pkey -in jwt-private.pem -pubout -out jwt-public.pem
```

4. 在项目根目录运行 `./scripts/start-distributed-backend.ps1`。脚本先初始化数据库、校验各库迁移并应用授权，再启动 Redis、RabbitMQ 和四个应用进程。Gateway 默认只映射到 `127.0.0.1:8100`。
5. 通过 Gateway 运行 [HTTP 冒烟验收](../docs/后端任务包.md#端到端验收)。同一用户重新登录后旧令牌失效，登出按会话 ID 原子撤销。管理员权限变更时，同时撤销 Redis 的对应会话。

## 初始化首个管理员

全新环境完成 User 库迁移并启动后，先通过公开注册接口创建一个专用账号，并妥善保存其密码。由有权限操作该部署 MySQL 容器的人员，在项目根目录执行：

```sh
python3 scripts/bootstrap-first-admin.py qa-first-admin
```

Windows 可用 `python`。使用自定义 Compose 项目名或环境文件时，补上启动时相同的 `--project-name`、`--env-file`。账号须替换为上一步已注册的账号，脚本不需要接收该账号的密码。

初始化只在没有活动管理员时提升指定账号。重复执行同一账号会报告已是管理员；已有别的管理员时，脚本拒绝变更。完成后使用该账号重新调用 `POST /api/user/login`，核对 `data.user.userRole=admin`。其后的管理员通过[管理员创建接口](../docs/api/backend-api-reference.md#创建管理员-post-apiuseradminregister)建立。

## Vite 预览中的 Swagger

先构建后端和前端，在项目根目录运行 `python3 scripts/prepare-swagger-preview.py`。脚本从后端 JAR 中提取 Swagger UI 到前端构建目录。前端重新构建后需要再运行一次。

在 `frontend/.env.production.local` 设置 `OJ_PREVIEW_OPENAPI=true`，重启 Vite preview。使用现有的预览入口访问 `/swagger-ui/index.html`。Postman 可导入同一入口下的 `/v3/api-docs`，并把请求环境的服务地址设为该预览入口。预览代理使用与 `/api` 相同的后端地址，部署用的 Nginx 配置不依赖这个预览功能。

## 服务地址与 Nacos

默认使用 Compose DNS，也支持在每个进程设置 `OJ_NACOS_ADDRESS`、`OJ_ADVERTISE_IP`、`OJ_NACOS_NAMESPACE`、`OJ_NACOS_USERNAME` 和 `OJ_NACOS_PASSWORD`。默认分组为 `OJ`，可通过 `OJ_NACOS_GROUP` 设置。实例注册地址须为其他服务可达的私网 IP。生产部署为业务、数据和执行节点设置私网访问控制，并在入口配置 HTTPS。

## 应用健康探针

在应用进程所在的网络命名空间内访问回环地址（容器内默认端口 8100）。探针返回 HTTP 200 与 `{"status":"UP"}`，或 HTTP 503 与 `{"status":"DOWN"}`。Nginx 和 Gateway 不转发这些路径。

- `GET /actuator/health/liveness` 仅检查应用自身的存活状态。MySQL、Redis 和 RabbitMQ 中断时，存活探针仍可通过。
- `GET /actuator/health/readiness` 检查应用是否已完成启动，以及该角色需要的依赖。User 检查自身 MySQL 和 Redis，Question 检查自身 MySQL，Gateway 检查 Redis，Judge 检查自身 MySQL 和沙箱配置。同进程模式检查三套数据库及沙箱配置。
- `GET /actuator/health/worker` 在包含 Judge 的进程可用。数据库队列模式检查 Judge 数据库及沙箱配置。RabbitMQ 模式额外检查可用的 AMQP 通道。RabbitMQ 暂时中断时，Judge API 可继续按原有背压规则受理并写入 Outbox。

`GET /actuator/health` 等同于应用就绪探针。当前探针不发起实际判题，也不代替完整的部署链路冒烟测试。

## 独立 Linux 沙箱

- 使用独立 Linux 执行节点，Docker Engine 使用本机 systemd cgroup 驱动和 cgroup v2。Runner 服务账号需能连接专用 Docker socket 并通过系统 systemd 管理自己的瞬态 slice。节点必须提供 `memory.peak`。不要把业务数据库或业务卷挂到执行节点。
- 使用固定摘要的维护中基础镜像构建 [Java](../oj-code-sandbox/Dockerfile)、[Python](../oj-code-sandbox/Dockerfile.python)、[C/C++](../oj-code-sandbox/Dockerfile.native)、[Go](../oj-code-sandbox/Dockerfile.go) Runner 镜像，推送到镜像仓库后按完整摘要预拉取。Go 使用镜像内预编译的只读标准库缓存。C 与 C++ 可分别发布，也可登记同一个 GCC 镜像摘要。
- 在执行节点编译并安装可信启动器，确保它仅由节点管理员维护。使用 `cc -std=c17 -Wall -Wextra -Werror -O2 -static oj-code-sandbox/launcher.c -o oj-sandbox-launcher`，安装到 `/usr/local/libexec/oj-sandbox-launcher`，或通过 `OJ_SANDBOX_LAUNCHER` 指定绝对路径。该程序使用本机 CPU 架构和支持 pidfd 的 Linux 内核。
- 将 `OJ_SANDBOX_IMAGES` 设为只读 JSON 配置文件的路径。键是 `java`、`python`、`c`、`cpp`、`go` 中实际部署的语言，值是至少包含一个完整 `registry/repository:tag@sha256:…` 镜像引用的数组。同一语言可同时登记新旧摘要。Java 单语言部署仍可用 `OJ_SANDBOX_IMAGE` 指定一个镜像引用。
- 执行节点设置 `OJ_SANDBOX_TOKEN`、`OJ_SANDBOX_BIND`、`OJ_SANDBOX_TLS_CERT` 和 `OJ_SANDBOX_TLS_KEY` 后运行 `python3 oj-code-sandbox/runner.py`。配置专用且权限为 0700 的 `OJ_SANDBOX_WORK`。同一节点上使用唯一的 `OJ_SANDBOX_WORKER_ID`。
- Judge 使用 `OJ_SANDBOX_FIXTURES=false`、`OJ_SANDBOX_URL=https://执行节点:8190` 和相同的 `OJ_SANDBOX_TOKEN`，由 Java 信任库验证证书。执行镜像由数据库语言目录和提交记录指定。配置脚本及停用顺序见[语言配置](README.md#配置判题语言)。
- 在执行节点验证编译、用例隔离、最低 64 MiB、限时、峰值、OOM、输出超限、断网与资源回收。网关上不应出现沙箱路由。Python 边界测试用 `python3 -m unittest discover -s oj-code-sandbox` 运行。

Runner 启动前会用每个已登记镜像运行可信探针，确认 Docker 的父 cgroup 能读取实际峰值。完成的批次记录 `memory_measurement`，包含节点、语言、用例数及缺测数，可按节点和语言汇总缺测率。

## 判题进度

先部署 Judge V6 数据库迁移。支持进度通知的沙箱在占用槽位后发送 `SANDBOX_ACCEPTED` 响应头，Judge 用本次租约写入受理标记。待最终判定入库，`GET /api/judge/progress/{id}` 返回 `RESULT_READY`。前端收到该码后读取提交详情。带 `waitMs=3000` 的进度请求会提前返回已就绪结果，旧沙箱仍可用原响应完成判题。
