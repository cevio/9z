# 首页编排服务

- 本包以 `home` 注册，负责首页发布目录、基础内容、区块编排和面向前台的缓存。协议由 [@9z/home-shared](../home-shared/README.md) 提供。
- `src/app.ts` 装配 Ainess，`src/ainess.config.ts` 读取 Registry 地址，`src/cli.ts` 提供启动命令。`src/controllers/navigation/home/` 只放 `navigation.home.*` 的内部 Micro Controller。
- `src/entities/` 映射 PostgreSQL 表。`src/models/` 管理快照、撤回与编排的版本校验和读写。`src/services/` 负责前台缓存的回源与提交后的刷新。编辑读取使用数据库中的最新值。
- 服务发布自己维护的公开区块。Home 持久化引用，Gateway 验证构建并装配 Flight。后台身份校验与指向编排页的「后台」链接由 Admin 提供。
- 使用 [README](README.md) 的隔离 PostgreSQL、单节点 Redis 和真实 Redis Cluster 验证入口、并发、缓存、服务重启与回收。全仓验证使用根目录 `pnpm test`。
