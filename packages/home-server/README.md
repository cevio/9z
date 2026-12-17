# @9z/home-server

Home 以 `home` 注册到 Ainess Registry。各服务通过 [@9z/home-shared](../home-shared/README.md) 发布首页导航与 RSC 目标。Admin 在 `/control/overview` 提供管理员编辑界面。Gateway 请求一次 `navigation.home.resolve` 获得有序页面数据，在 `/` 装配各服务的 Flight。

## 数据归属

- PostgreSQL 表 `home_publications` 按发布服务的 `namespace` 保存最新修订号和条目。空快照保留修订号，旧发布不能覆盖新发布。同版本同内容重放成功。
- PostgreSQL 表 `home_layouts` 保存首页的修订号和正文区块。正文按 [Home 布局协议](../home-shared/README.md) 保存单行区块、分栏比例和各栏内容，解析时保持分栏顺序。首个写入使用唯一主键，后续写入按读取时的修订号做条件更新。首次运行正文为空。
- Home 通过 [业务配置](../configs-shared/README.md) 发布并订阅 `home.site`。站名默认「个人网站」，页脚文案默认空。旧数据按[升级步骤](../configs-server/README.md#启动与升级)一次迁移。
- 站点链接由发布服务的路径生成。站点介绍仅存 `{ kind: 'site-intro' }`，与服务区块一样独占一行。已有布局保持原样。RSC 区块只保存服务名和条目 ID。服务撤回后首页隐藏对应区块，后台可以保留位置或移除。使用原 ID 重新发布时，保留的引用自动解析到当前构建。解析结果保留 `{ kind, namespace, id }` 并追加当前构建的 `target`。相同入口的多个区块按 ID 区分。每个服务维护自己的 RSC 正文，Home 不保存 Flight、推荐列表或资源卡片。前台使用版本化缓存空间，升级后旧快照自然过期。
- 编辑器从 PostgreSQL 读取最新快照与布局。前台经 `@ainess/ioredis/cache` 缓存已解析的区块和导航。编辑和前台返回数据时分别组合本机最新站点快照，无需等待缓存过期。缓存按 PostgreSQL 地址、数据库和 schema 隔离。未命中时在同一个可重复读事务内读取两张表并回填，缓存有效期为 60 秒。发布、撤回和保存提交后立即刷新缓存。刷新失败会记录警告，数据库提交仍然有效，旧缓存到期后重新加载。Redis Cluster 建议使用主节点读以避免复制延迟。
- Home 缺席时首页和编排页所需的数据不可用。其他服务的独立页面仍由 Gateway 按公开清单转发。Redis 缓存丢失可从数据库恢复，Redis 连接故障仍可能影响前台读取。生产部署需备份 PostgreSQL。

## 启动与部署

从配置中心读取站点共用的 `typeorm.config.yaml` 和 `redis.config.yaml`。数据库连接字段沿用[用户中心配置](../user-center-server/README.md)。PostgreSQL 账号需能访问当前 schema。启用 `synchronize` 时，TypeORM 根据 `src/entities/home.ts` 在启动时创建两张表。关闭同步时应在上线前按实体准备表结构。Redis 单机使用顶层 `host` 和 `port`，集群使用 `startupNodes`。

```sh
pnpm build
pnpm --filter @9z/home-server start
```

启动入口和 `home-server` bin 共用 Commander，默认环境文件为 `~/.registry/.env`，可以用 `--env-file` 指定。通过 `REGISTRY_HOST`、`REGISTRY_PORT` 连接 Registry，Micro 使用系统分配的端口。程序化入口为 `createHomeApp(address).start()`，停机调用 `running.stop()`，由框架排空入口并释放客户端。

部署时先准备数据库和 Redis，再启动 Home，并更新 Gateway、Admin 及其他发布方。原 Gateway 的导航 Redis 键不再读取，发布服务向 Home 重新发布快照。Admin 启动时自动发布「后台」。独立 RSC 资源仍按 [Gateway 发布流程](../gateway-server/README.md#rsc-发布) 部署。

## 验证

设置 `HOME_PG_TEST_URL` 指向允许创建临时 schema 的隔离 PostgreSQL。运行 `pnpm --filter @9z/home-server test`，本机需要 `redis-server`。测试检查两个实例并发写入、缓存命中、清空临时 Redis 后重启恢复、构建升级、撤回与 RPC 大小限制。集群测试额外设置 `HOME_TEST_REDIS_NODES` 为隔离 Redis Cluster 的启动节点 JSON 数组。测试只清空自己启动的单机 Redis。

根目录 `pnpm test` 同时验证 Gateway 和 Admin 的页面操作。浏览器测试需要 Google Chrome，用户中心集成需要另设 `USER_CENTER_PG_TEST_URL`。
