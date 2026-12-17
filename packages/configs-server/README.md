# @9z/configs-server

以 `configs` 向 Registry 注册。服务为后台提供「设置」一级导航、RSC 页面和配置存储。站点、博客和用户中心各自发布定义，其他微服务按 [共享包接入说明](../configs-shared/README.md) 扩展。配置目录按发布来源筛选，`home.site` 置顶。一个条目一次保存，其他条目的草稿留在当前页面。

## 接口和权限

| 接口 | 输入和结果 |
| --- | --- |
| `GET /control/configs/settings` | Admin 核验已发布的路径、会话与后台准入等级，转交 `view.settings`。本服务仅允许超级管理员访问并返回含目录、数值和修订号的 Flight |
| `PUT /-/configs/settings` | 同源 Web 超级管理员提交 `{ namespace, key, definitionRevision, revision, values }`，完整校验该条目并返回 `{ revision }`。400 输入无效、401 需登录、403 权限或来源不符、404 未登记、409 定义或值版本冲突。保存结果不明时重新读取 |
| `configs.publish` | 内部。接收定义，按 Registry 地址反查每个副本的 `configs.describe({ namespace, key })`。一致后登记并返回空字节。没有可用提供方或版本混用时等待重新发布。冒用、同版本不同定义、旧定义及不兼容的值会被拒绝 |
| `config.watch` | 内部。按单一来源、键和共享字段接收完整快照与心跳。定义尚未登记时用心跳保持订阅，首次登记事务提交后通知各实例读取快照。已登记后拒绝跨组、未知和未共享字段 |

字段归属与配置标识分开。改标题、分组等需提高 `definitionRevision`，保留现有值与值版本。新增字段使用定义中的默认值。若变更会使已有值失效，先规划显式数据迁移。相同定义重发以及相同值保存都是幂等操作。提供方离线时仍可编辑已登记的通用字段。

## 保存与订阅

PostgreSQL 表 `business_configs` 的主键为 `(namespace, key)`，存储定义、值和当前值修订号。保存锁定一行并核对两个版本，值变化时在同一事务写入新版本、`config_changes` 的管理员及值快照、`pg_notify` 的标识和修订号。回滚不通知。保存成功表示数据库已提交，各订阅进程随后独立应用。

保存 `home.site` 成功后，页面通过同源 `BroadcastChannel` 通知已打开的编排和站名组件。接收方只使用通过校验的新版公开站点资料，离开页面时关闭频道。其他配置和未保存的草稿不参与通知。服务端订阅独立运行。

每个实例有独立的 PostgreSQL 连接执行 `LISTEN business_configs`。连接建好或恢复后唤醒订阅端重新读取数据库。每条流先登记监听，再读取首份快照，读取时的并发通知会触发下一次读取。慢消费可以合并中间版本。通知只用于唤醒，状态以最新已提交记录为准。空闲流每 10 秒发心跳。实例关闭时清理任务和连接。

## 启动与升级

需要 Ainess Registry、配置中心和支持 LISTEN 的 PostgreSQL 直连地址。共用 `typeorm.config.yaml`，由 TypeORM 实体定义表结构。部署地址、可信来源、SMTP 及其他凭据由原服务维护。后台页面需要 Gateway、Admin、授权中心和用户中心。发布服务可独立启动，配置服务恢复后重试登记。

从根目录执行 `pnpm build` 后运行 `pnpm --filter @9z/configs-server start`。CLI 与 `configs-server` bin 默认读取 `~/.registry/.env` 中的 `REGISTRY_HOST` 和 `REGISTRY_PORT`。程序入口为 `createConfigsApp(address).start()`，使用 Node 的 `react-server` 条件，退出时调用 `running.stop()`。

旧站升级时暂停后台写入并备份原始布局。先运行新配置服务和 Home，等 `home.site` 完成登记。一次事务中锁定原布局和新配置，确认新配置仍为首版默认值，将 `home_layouts.content.title` 映射到 `name`、`footer` 映射到同名字段，按站点定义校验并记录修订、历史和通知。核对读回值后从原布局移除这两个字段，保持 `revision` 与 `blocks` 不变。若站点配置已有人修改，先核对差异。新安装无需迁移。Home 使用独立的布局缓存键，旧键自行到期。

## 验证

先完成根目录构建。将 `CONFIGS_PG_TEST_URL` 设置为允许创建临时 schema 的隔离 PostgreSQL 地址，运行 `pnpm --filter @9z/configs-server test`。需本机安装 Chrome 和 Redis，也可用 `CONFIGS_TEST_REDIS_NODES` 提供隔离集群节点 JSON 数组。集成测试启动独立 Registry 和配置中心，覆盖双实例推送、回滚、重连、并发和权限，并从 Gateway 验证 HTML、Flight 和浏览器交互。未指定测试库时跳过数据库用例。打包执行 `pnpm --filter @9z/configs-server pack`，prepack 仅保留发布清单指定的 RSC 构建。
