# `@9z/admin-server`

本包以 `control` 注册到 Ainess Registry，负责后台导航、控制台总览和 RSC 外壳。业务服务通过 [`@9z/admin-shared`](../admin-shared/README.md) 发布后台导航。

`src/app.ts` 装配 Ainess 应用。`src/controllers/overview.rsc.ts` 装配为 `view.overview`。`src/controllers/navigation/` 下的 `*.rpc.ts` 装配为内部方法 `navigation.list`、`navigation.publish`。导航 Model 负责快照与修订。

## 配置与启动

Admin 无需专属 YAML。启动时 `controlShell` 按 `dist/rsc-publication.json` 加载同一份构建，分别校验并绑定总览 `shell` 和错误页 `page-error`。新实例接收流量前，使用该清单按 [Gateway RSC 发布流程](../gateway-server/README.md#rsc-发布) 发布本次产物。

先启动 Ainess Registry 和配置中心。应用通过 `REGISTRY_HOST` 和 `REGISTRY_PORT` 找到 Registry，本地默认 `127.0.0.1:9900`。所有服务共用配置中心目录下的 `redis.config.yaml`。单节点在顶层使用 `host`、`port`，需要认证时填写 `password`。Redis Cluster 使用 `startupNodes`，节点密码放在 `clusterOptions.redisOptions.password`。

Micro 监听地址优先读取 `MICRO_HOST`，省略时由 Ainess 自动选择 IP，端口由系统分配。

运行 `pnpm build` 后，执行 `pnpm --filter @9z/admin-server start`。`start` script 和 `admin-server` bin 共用一个 Commander 入口，由 `ainess start` 加载 `~/.registry/.env`。从仓库根目录执行 `pnpm --filter @9z/admin-server start --env-file ./local.env` 可以指定根目录下的环境文件。bin 安装到 `PATH` 后可直接执行 `admin-server --env-file ./local.env`。

程序化宿主使用 `node --conditions=react-server` 运行，可传 Registry 地址给 `createAdminApp({ host, port })`，通过 `app.start()` 启动并调用 `running.stop()` 停止。Ainess 负责注销 Micro 服务、关闭配置订阅和 Redis 连接。

Redis Hash `9z:catalog:admin` 保存各服务独立的发布修订号和导航快照。服务副本共用配置指向的 Redis。写入和权威读取均为单键操作，Cluster 模式下走主节点。

## 控制台和子服务视图

- Admin 在 Micro 入口启动后通过 [@9z/home-shared](../home-shared/README.md) 向 Home 发布 `control` 的「后台管理」条目，链接为 `/control/overview`。各副本发布相同的修订号和内容。Home 暂时不可用时，Admin 启动后继续等待并重试发布。
- `/control/overview` 直达 `control` 的 `view.overview`。后台页面共享 Admin 的访问检查。未登录时跳转到授权中心并携带返回地址，当前 `is_admin` 为 `false` 时返回 403。鉴权通过后，Admin 读取导航并用已发布的外壳生成包含完整布局的 Flight 流，Gateway 通过通用宿主输出页面。
- 控制台布局与菜单沿用 [sidebar-07](https://ui.shadcn.com/r/styles/new-york-v4/sidebar-07.json)，通过共享 UI 组件实现。桌面侧栏可收起为图标栏，窄屏使用抽屉，按 Ctrl+B 或 ⌘B 可以切换。侧栏固定展示「总览」，随后按顺序展示服务发布的一级链接和折叠分组。分组的 `children` 显示为二级链接。
- 一级导航可指定 Lucide 图标名 `users`、`file-text`、`frame`、`gamepad-2` 或 `layout-grid`。省略 `icon` 或名称未登记时，显示原有默认图标。
- 控制台把导航条目渲染为 `/control/{namespace}/{...paths}`。例如 `blog` 发布 `posts/drafts` 后，用户访问 `/control/blog/posts/drafts`。Gateway 将请求交给 `control`，Admin 校验管理员身份和导航发布记录，再调用 `blog` 的 `view.posts.drafts`。目标服务渲染 Flight，浏览器保留原始后台 URL。
- 侧栏底部显示当前登录账号的头像、昵称和邮箱。菜单沿用 sidebar-07 的账号布局，提供「修改个人信息」和「退出登录」。资料入口打开 `/user-center/profile`。退出入口打开确认弹窗，确认后才调用 Auth Center 撤销当前会话。
- 发布服务可在自己的 RSC 构建中从 `@9z/admin-server/layout` 导入 `ControlShell`。页面鉴权后，传入当前会话的 `account`、通过 `listAdminNavigation()` 读取的导航快照、当前页面的绝对路径（不含查询参数）、标题和正文。发布服务以自己的 RSC 目标输出完整页面。
- 空快照撤回该服务的导航条目。业务服务负责判断具体资源的访问权限。

### 总览与首页编排

在 `/control/overview` 点击站点名称或页脚旁的编辑按钮修改文案。「添加内容」支持标题、段落、图片地址和替代文本、链接文字和地址。通过拖拽或上下移动按钮调整顺序。已发布的导航自动显示，由发布服务维护。

服务区块由各服务发布 RSC 目标。管理员可以添加、排序和移除整个区块。预览用区块名称和来源表示位置，「查看首页」会在新窗口打开已保存的实际页面。服务撤回的区块保留原位置，公开首页隐藏它。

编辑和预览只改变当前页面的草稿。「保存更改」向 `PUT /-/control/overview` 发送完整布局及读取时的 `revision`。Admin 重新检查同源、Web 会话和当前管理员权限，校验布局后调用 Home 的 `navigation.home.save`。成功返回新修订号并立即生效。无会话返回 401，无权限或跨站请求返回 403，内容不合法或新增的区块已撤回返回 400，版本冲突返回 409。冲突后保留当前草稿供核对，刷新后才能基于最新版本继续修改。

### 页面错误

已装配的后台页面通过 `src/http/admin-page-error.ts` 处理权限拒绝和渲染开始前的失败。Admin 使用与控制台外壳同一份 RSC 产物渲染 `src/views/page-error.tsx`，向 Gateway 发出带原始状态的 Flight。浏览器保留请求地址。权限与路径错误提供返回操作，服务异常提供重新加载。

### 构建外壳

运行 `pnpm build` 或 `pnpm --filter @9z/admin-server... build` 时，Admin 先删除本包的 `dist/`，再将控制台外壳和错误页构建为同一份独立 RSC 产物的两个入口。每次构建使用新的 ID，产物位于本包 `dist/rsc/<buildId>`。构建完成后写入 `dist/rsc-publication.json`，记录渲染服务 `control` 和产物相对于该文件的路径。部署时保留该发布文件及对应产物，并确保 Node.js 能解析到 React 和 Ainess 依赖。

需要单独导出产物时，运行 `pnpm --filter @9z/admin-server build:shell release-1`，可以在构建 ID 后指定输出目录。带构建 ID 的调用保留现有自动发布文件。

构建完成后运行 `pnpm --filter @9z/admin-server pack`，在同一工作树内依次执行构建和打包。`prepack` 校验 `dist/rsc-publication.json` 引用的 RSC 产物，并只收录该目录。

## 验证

在仓库根目录运行 `pnpm test`。后台的集成测试使用本地 `redis-server` 可执行文件，启动真实 Ainess Registry 和 Config Center，验证两个实例共享导航、未登录跳转和权限拒绝，并使用已发布的 RSC 产物从 `view.overview` 的 Flight 渲染侧栏、面包屑和首页编辑器。Gateway 浏览器测试覆盖编辑、预览、保存和首页回读。
