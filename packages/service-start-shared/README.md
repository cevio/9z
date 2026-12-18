# @9z/service-start-shared

服务包的 CLI 使用 `runServiceCli()` 声明命令名、工作区包名、应用配置路径和所需 Node 条件。该函数委托 `ainess start` 执行应用，加载显式指定或 `~/.registry/.env` 中的环境，转发 `SIGINT` 与 `SIGTERM`，并以 Ainess 子进程的退出状态结束命令。

`runServiceCli(options, configure?)` 在解析参数前调用可选的 `configure(program)`。服务用它注册自己的 Commander 子命令。命中子命令时只运行该操作，不启动 Ainess。

直接运行 bin 时，环境文件相对于进程工作目录。通过工作区对应包的 `start` script 启动时，环境文件相对于执行 pnpm 的目录。

应用配置使用 `registryAddressFromEnv()` 读取 `REGISTRY_HOST` 和 `REGISTRY_PORT`，默认地址为 `127.0.0.1:9900`。各服务仍拥有自身 Commander 命令和应用配置入口。

使用 PostgreSQL 的服务将 `typeormSubscription` 传给 `typeormFromConfig()`，共享 `typeorm.config.yaml` 的连接与同步选项。各服务自行声明实体和驱动。

使用 Redis 的服务把 `redisSubscription` 传给 `ioredisFromConfig()`，统一订阅 `redis` 命名空间的单节点、Unix socket 和集群连接字段。Redis 客户端的装配和生命周期仍由各服务的 Ainess 插件管理。
