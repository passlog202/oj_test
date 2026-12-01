# OJ 数据库基线

本说明与 v1.9.0 架构设计对齐。当前数据库基线为 MySQL 8.4.13 和 Flyway 13.12.1；三套迁移的当前版本分别为 User V1、Question V5、Judge V6。数据库端口默认只绑定 127.0.0.1。生产环境独立配置 TLS、网络和密钥。

## 初始化本地数据库

从项目根目录执行。先将 `deploy/.env.example` 复制为 `deploy/.env`，为七个密码字段分别写入不同的 32–128 位十六进制随机值。该文件已加入忽略规则。初始化脚本仅在 MySQL 数据卷为空时运行。MySQL 启动后修改环境变量不会轮换已创建的账号密码。

```powershell
docker compose --env-file deploy/.env -f deploy/compose.database.yml up -d --wait mysql
docker compose --env-file deploy/.env -f deploy/compose.database.yml run --rm migrate-user
docker compose --env-file deploy/.env -f deploy/compose.database.yml run --rm migrate-question
docker compose --env-file deploy/.env -f deploy/compose.database.yml run --rm migrate-judge
docker compose --env-file deploy/.env -f deploy/compose.database.yml exec -T mysql sh -c 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" mysql --protocol=socket -u root < /opt/oj/runtime-grants.sql'
```

迁移结束后执行最后一道表级授权。该 SQL 可重复执行，也会撤销已有 V1 部署的库级应用权限。运行账户只访问业务表；Question 对发布版本和统计去重表仅可读取和插入。Flyway 历史表由迁移账户管理。生产使用独立管理员执行同样的权限策略，旧连接池在切换后重建。

MySQL 健康检查会验证 Judge 迁移账户能认证并访问其 schema。它表示建库和初始化授权已就绪，表结构版本以 Flyway 结果为准。

## 从 V1 升级

保留 V1 脚本和校验和。升级前在 Judge 数据库检查下列查询。若有结果，先对照权威提交终态及 Question 已应用的统计事件，确定应保留的记录。迁移会拒绝重复数据，避免自动删除需要核对的事件。

```sql
SELECT submit_id, COUNT(*) AS finished_events
FROM outbox
WHERE event_type = 'JUDGE_FINISHED'
GROUP BY submit_id
HAVING COUNT(*) > 1;
```

随后执行上面的迁移和授权命令。

| 服务 | 当前增量迁移 |
| --- | --- |
| User | 当前为 V1 |
| Question | V2 加统计去重保留期索引；V3 加 publication_version，已有题目的计数从 0 起步，并保留原发布状态及快照指针；V4/V5 对草稿及历史快照增加 64–256 MiB 内存范围校验 |
| Judge | V2 加终态事件虚拟键；V3 加跨代次终态事件唯一键；V4 新增语言目录，初始全部停用；V5 新增竞赛、固定题面和参赛报名，并将竞赛提交关联到参赛者与竞赛题目；V6 增加本次租约的沙箱受理标记，用于轻量进度查询 |

运行 Question V4/V5 前，在 Question 库检查下面的 SQL。草稿超界时通过正常编辑修正。历史发布版本仍有引用时保留原快照，延期执行 V5 或单独评审兼容迁移。

```sql
SELECT question_id, memory_limit_kib FROM question_draft_case_set
WHERE memory_limit_kib NOT BETWEEN 65536 AND 262144;
SELECT id, question_id, memory_limit_kib FROM question_revision
WHERE memory_limit_kib NOT BETWEEN 65536 AND 262144;
```

若已有 Judge V3 迁移失败，保留失败记录，查明并修正原因，核对实际表结构后再按 Flyway 流程恢复。表量较大的环境先用有代表性的数据量评估索引构建与元数据锁等待。

## Spring Boot 数据源

三套 application-db.yml 随各业务服务资源目录提供。服务接入时启用 db profile，独立注入下列环境变量。应用只使用运行账户，Flyway CLI 单独由迁移账户执行。

| 环境变量 | 用途 |
| --- | --- |
| SPRING_PROFILES_ACTIVE | 包含 db |
| OJ_DB_URL | 本地示例 jdbc:mysql://127.0.0.1:3306/oj_judge?sslMode=DISABLED&allowPublicKeyRetrieval=true |
| OJ_DB_USER | 对应 oj_user_app、oj_question_app 或 oj_judge_app，配置已有同名默认值 |
| OJ_DB_PASSWORD | 对应服务的 APP 密码，由运行环境注入 |
| OJ_DB_POOL_MAX / OJ_DB_POOL_MIN_IDLE | 单实例初值 8 / 1，按各服务实例数和数据库连接预算调整 |
| OJ_DB_POOL_WAIT_MS / OJ_DB_POOL_VALIDATION_MS | 初值 1000 / 500 毫秒，连接验证超时须小于取连接超时 |

应用依赖应包含 MySQL Connector/J 和数据源实现。生产 JDBC URL 使用 sslMode=VERIFY_IDENTITY 和受信任的 CA。

## 数据归属与迁移

- User 持有 user。
- Question 持有 question、question_draft_case_set、question_revision 和 question_stat_applied。
- Judge 持有 question_submit、outbox、contest、contest_question 和 contest_participant。
- 发布版本、判题状态和事务边界见架构文档第七章。Compose 仅启动数据库与显式请求的迁移服务。

## 关联契约与验证状态

- [管理员发布与沙箱 OpenAPI](../contracts/oj-publication-sandbox.openapi.yaml) 定义 publicationVersion 及发布、下架请求。应用 API 前先执行 Question V5；发布版本字段由 [Question V3](../oj-question-service/src/main/resources/db/migration/V3__add_publication_version.sql) 提供。
- 已在 MySQL 8.4.13 直接执行 SQL，验证空库建表、已有题目 V2 升级至 V3、原发布状态与快照指针保留，以及同版本并发更新只成功一次。Docker Hub 已确认两种镜像摘要均同时支持 linux/amd64 与 linux/arm64。另有一次在原生 MySQL 空库上使用 Flyway Maven 插件执行迁移与校验，当时包含 User 1 个、Question 5 个、Judge 3 个迁移。Compose 启动及 Flyway CLI 迁移仍需单独验证。

## 本地初始化脚本

Windows 可使用 `scripts/init-local-database.ps1` 生成三库账号口令并运行 Compose、Flyway 与表级授权。脚本跳过现有 .env，不覆盖已有凭据。用 `-SkipStartup` 只生成环境文件。后端运行与验收见 [后端任务包](../docs/后端任务包.md)。

分进程启动入口会先完成三库迁移、校验与授权，再启动业务进程。见[分进程部署](backend.md)。

## 配置判题语言

完成迁移与授权后，通过部署账户配置 Judge 语言。Compose 环境从项目根目录运行 `python3 scripts/configure-judge-language.py java --digest <镜像摘要> --toolchain-version <版本>`。语言、版本和当前摘要在数据库中一并更新。使用 `--disable` 停止接收该语言的新请求。使用 `java --trusted-fixtures` 和 `OJ_SANDBOX_FIXTURES=true` 启用专用测试数据库中的 Java 固定夹具。

实际部署先确认所有 Runner 都允许并预拉取对应摘要，再启用该语言。停用后保留仍有未完成任务引用的镜像。参见[后端部署](backend.md)。
