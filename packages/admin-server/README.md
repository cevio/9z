# `@9z/admin-server`

本包以 `control` 注册到 Ainess Registry，负责后台导航、控制台总览和 RSC 外壳。业务服务通过 [`@9z/admin-shared`](../admin-shared/README.md) 发布后台导航。

`src/app.ts` 装配 Ainess 应用。`src/controllers/` 下的 `*.rpc.ts` 由 Ainess Loader 按相对路径装配，包括总览 `overview` 和外壳流 `rsc.render`。导航 Model 负责快照与修订。

## 配置与启动

Admin 无需专属 YAML。控制台外壳在启动时从构建生成的 `dist/rsc-publication.json` 加载。与 Gateway 一起部署时，使用同一次构建自动发布的产物。

先启动 Ainess Registry 和配置中心。应用通过 `REGISTRY_HOST` 和 `REGISTRY_PORT` 找到 Registry，本地默认 `127.0.0.1:9900`。所有服务共用配置中心目录下的 `redis.config.yaml`。单节点在顶层使用 `host`、`port`，需要认证时填写 `password`。Redis Cluster 使用 `startupNodes`，节点密码放在 `clusterOptions.redisOptions.password`。

Micro 监听地址优先读取 `MICRO_HOST`，省略时由 Ainess 自动选择 IP，端口由系统分配。

运行 `pnpm build` 后，执行 `pnpm --filter @9z/admin-server start`。`start` script 和 `admin-server` bin 共用一个 Commander 入口，由 `ainess start` 加载 `~/.registry/.env`。从仓库根目录执行 `pnpm --filter @9z/admin-server start --env-file ./local.env` 可以指定根目录下的环境文件。bin 安装到 `PATH` 后可直接执行 `admin-server --env-file ./local.env`。

程序化宿主使用 `node --conditions=react-server` 运行，可传 Registry 地址给 `createAdminApp({ host, port })`，通过 `app.start()` 启动并调用 `running.stop()` 停止。Ainess 负责注销 Micro 服务、关闭配置订阅和 Redis 连接。

Redis Hash `9z:catalog:admin` 保存各服务独立的发布修订号和导航快照。服务副本共用配置指向的 Redis。写入和权威读取均为单键操作，Cluster 模式下走主节点。

## 控制台和子服务视图

- Admin 在 Micro 入口启动后向 Gateway 的前台导航发布 `control` 的「后台管理」条目，链接为 `/control/overview`。各副本发布相同的修订号和内容。Gateway 暂时不可用时，Admin 启动后继续等待并重试发布。
- `/control/overview` 直达 `control` 的 `overview` RPC，由 `src/controllers/overview.rpc.ts` 返回外壳构建目标。Admin 输出 Flight 时读取控制台导航。Gateway 从自己的构建清单挂载同一份产物。
- 业务服务的后台页面仍通过 `/control/{namespace}/{...paths}` 访问。Gateway 读取 Admin 的导航快照，确认已启用该服务，再按剩余路径调用目标服务的文件 RPC。例如 `/control/blog/posts/drafts` 对应 `blog` 的 `posts.drafts` 方法。
- 至少发布一个导航条目即启用对应子服务，空快照停用入口。空路径条目保留在快照中，导航只显示指向具体管理页面的条目。
- Gateway 组合 Admin 外壳和子服务视图，按实际提供方渲染。业务服务负责资源权限，并可重定向到自身 `/control/{namespace}/{...paths}` 下的具体页面。

### 构建外壳

运行 `pnpm build` 或 `pnpm --filter @9z/admin-server... build` 时，Admin 会为 `src/views/control-shell.ts` 构建独立的 RSC 产物。每次构建使用新的 ID，产物位于本包 `dist/rsc/<buildId>`。构建完成后原子更新 `dist/rsc-publication.json`，记录渲染服务 `control` 和产物相对于该文件的路径。部署时保留该发布文件及对应产物，并确保 Node.js 能解析到 React 和 Ainess 依赖。

需要单独导出产物时，运行 `pnpm --filter @9z/admin-server build:shell release-1`，可以在构建 ID 后指定输出目录。带构建 ID 的调用保留现有自动发布文件。

构建完成后运行 `pnpm --filter @9z/admin-server pack`，在同一工作树内依次执行构建和打包。`prepack` 校验 `dist/rsc-publication.json` 引用的 RSC 产物，并只收录该目录。本地 `dist/rsc/` 保留历史构建。

## 验证

在仓库根目录运行 `pnpm test`。后台的集成测试使用本地 `redis-server` 可执行文件，启动真实 Ainess Registry 和 Config Center，验证两个实例共享导航、`overview` RPC 和外壳的 RSC 流式输出。后台委派从 Gateway 的 HTTP 集成测试验证。
