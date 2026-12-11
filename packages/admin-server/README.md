# `@9z/admin-server`

本包以 `control` 注册到 Ainess Registry，负责后台导航、控制台总览和 RSC 外壳。业务服务通过 [`@9z/admin-shared`](../admin-shared/README.md) 发布后台导航。

`src/app.ts` 装配 Ainess 应用。`src/controllers/overview.rsc.ts` 装配为 `view.overview`。`src/controllers/navigation/` 下的 `*.rpc.ts` 装配为内部方法 `navigation.list`、`navigation.publish`。导航 Model 负责快照与修订。

## 配置与启动

Admin 无需专属 YAML。控制台外壳在启动时从构建生成的 `dist/rsc-publication.json` 加载。与 Gateway 一起部署时，使用同一次构建自动发布的产物。

先启动 Ainess Registry 和配置中心。应用通过 `REGISTRY_HOST` 和 `REGISTRY_PORT` 找到 Registry，本地默认 `127.0.0.1:9900`。所有服务共用配置中心目录下的 `redis.config.yaml`。单节点在顶层使用 `host`、`port`，需要认证时填写 `password`。Redis Cluster 使用 `startupNodes`，节点密码放在 `clusterOptions.redisOptions.password`。

Micro 监听地址优先读取 `MICRO_HOST`，省略时由 Ainess 自动选择 IP，端口由系统分配。

运行 `pnpm build` 后，执行 `pnpm --filter @9z/admin-server start`。`start` script 和 `admin-server` bin 共用一个 Commander 入口，由 `ainess start` 加载 `~/.registry/.env`。从仓库根目录执行 `pnpm --filter @9z/admin-server start --env-file ./local.env` 可以指定根目录下的环境文件。bin 安装到 `PATH` 后可直接执行 `admin-server --env-file ./local.env`。

程序化宿主使用 `node --conditions=react-server` 运行，可传 Registry 地址给 `createAdminApp({ host, port })`，通过 `app.start()` 启动并调用 `running.stop()` 停止。Ainess 负责注销 Micro 服务、关闭配置订阅和 Redis 连接。

Redis Hash `9z:catalog:admin` 保存各服务独立的发布修订号和导航快照。服务副本共用配置指向的 Redis。写入和权威读取均为单键操作，Cluster 模式下走主节点。

## 控制台和子服务视图

- Admin 在 Micro 入口启动后向 Gateway 的前台导航发布 `control` 的「后台管理」条目，链接为 `/control/overview`。各副本发布相同的修订号和内容。Gateway 暂时不可用时，Admin 启动后继续等待并重试发布。
- `/control/overview` 直达 `control` 的 `view.overview`。后台页面共享 Admin 的访问检查。未登录时跳转到授权中心并携带返回地址，当前 `is_admin` 为 `false` 时返回 403。鉴权通过后读取后台导航，使用已发布的外壳构建生成 Flight 流。
- 控制台使用共享 UI 的侧栏、面包屑和折叠组件，桌面侧栏可收起为图标栏，窄屏使用抽屉。已发布的导航按服务提供的组名和顺序呈现，总览的正文区域留空。 [布局参考](https://ui.shadcn.com/view/new-york-v4/sidebar-07)
- 控制台把导航条目渲染为发布服务的页面地址。例如 `blog` 发布 `posts/drafts` 时，链接为 `/blog/posts/drafts`，Gateway 直接调用 `blog` 的 `view.posts.drafts`。
- 空快照撤回该服务的导航条目。业务服务负责判断具体资源的访问权限。

### 构建外壳

运行 `pnpm build` 或 `pnpm --filter @9z/admin-server... build` 时，Admin 会为 `src/views/control-shell.ts` 构建独立的 RSC 产物。每次构建使用新的 ID，产物位于本包 `dist/rsc/<buildId>`。构建完成后原子更新 `dist/rsc-publication.json`，记录渲染服务 `control` 和产物相对于该文件的路径。部署时保留该发布文件及对应产物，并确保 Node.js 能解析到 React 和 Ainess 依赖。

需要单独导出产物时，运行 `pnpm --filter @9z/admin-server build:shell release-1`，可以在构建 ID 后指定输出目录。带构建 ID 的调用保留现有自动发布文件。

构建完成后运行 `pnpm --filter @9z/admin-server pack`，在同一工作树内依次执行构建和打包。`prepack` 校验 `dist/rsc-publication.json` 引用的 RSC 产物，并只收录该目录。本地 `dist/rsc/` 保留历史构建。

## 验证

在仓库根目录运行 `pnpm test`。后台的集成测试使用本地 `redis-server` 可执行文件，启动真实 Ainess Registry 和 Config Center，验证两个实例共享导航、未登录跳转、权限拒绝和管理员通过 `view.overview` 收到的页面流。
