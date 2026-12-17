# `@9z/admin-server`

本包以 `control` 注册到 Ainess Registry，负责后台导航、首页编排和 RSC 外壳。业务服务通过 [`@9z/admin-shared`](../admin-shared/README.md) 发布后台导航。

`src/app.ts` 装配 Ainess 应用。`src/controllers/overview.rsc.ts` 装配为 `view.overview`。`src/controllers/navigation/` 下的 `*.rpc.ts` 装配为内部方法 `navigation.list`、`navigation.publish`。导航 Model 负责快照与修订。

## 配置与启动

Admin 无需专属 YAML。启动时 `controlShell` 按 `dist/rsc-publication.json` 加载同一份构建，分别校验并绑定编排页 `shell` 和错误页 `page-error`。新实例接收流量前，使用该清单按 [Gateway RSC 发布流程](../gateway-server/README.md#rsc-发布) 发布本次产物。

先启动 Ainess Registry 和配置中心。应用通过 `REGISTRY_HOST` 和 `REGISTRY_PORT` 找到 Registry，本地默认 `127.0.0.1:9900`。所有服务共用配置中心目录下的 `redis.config.yaml`。单节点在顶层使用 `host`、`port`，需要认证时填写 `password`。Redis Cluster 使用 `startupNodes`，节点密码放在 `clusterOptions.redisOptions.password`。

Micro 监听地址优先读取 `MICRO_HOST`，省略时由 Ainess 自动选择 IP，端口由系统分配。

运行 `pnpm build` 后，执行 `pnpm --filter @9z/admin-server start`。`start` script 和 `admin-server` bin 共用一个 Commander 入口，由 `ainess start` 加载 `~/.registry/.env`。从仓库根目录执行 `pnpm --filter @9z/admin-server start --env-file ./local.env` 可以指定根目录下的环境文件。bin 安装到 `PATH` 后可直接执行 `admin-server --env-file ./local.env`。

程序化宿主使用 `node --conditions=react-server` 运行，可传 Registry 地址给 `createAdminApp({ host, port })`，通过 `app.start()` 启动并调用 `running.stop()` 停止。Ainess 负责注销 Micro 服务、关闭配置订阅和 Redis 连接。

Redis Hash `9z:catalog:admin` 保存各服务独立的发布修订号和导航快照。服务副本共用配置指向的 Redis。写入和权威读取均为单键操作，Cluster 模式下走主节点。

## 控制台和子服务视图

- Admin 在 Micro 入口启动后通过 [@9z/home-shared](../home-shared/README.md) 向 Home 发布 `control` 的「后台」条目，链接为 `/control/overview`。各副本发布相同的修订号和内容。Home 暂时不可用时，Admin 启动后继续等待并重试发布。
- `/control/overview` 直达 `control` 的 `view.overview`。未登录时跳转授权中心并携带返回地址。每次后台请求向用户中心查询当前等级。0 和禁用账号无权进入控制台，不返回后台导航。1、2 看到相同的完整已发布菜单。编排读写仅限 2，1 在原地址收到带外壳的 403，可自行选择其他已发布页面。此时不读取编排数据或预览。
- 控制台布局与菜单沿用 [sidebar-07](https://ui.shadcn.com/r/styles/new-york-v4/sidebar-07.json)，通过 `@9z/ui-shared` 的 Radix UI 和 New York 组件实现。桌面侧栏默认展开，可收起为带文字提示的图标栏。用户手动切换时，shadcn 将桌面侧栏偏好保存到有效期 7 天的 `sidebar_state` Cookie。各后台页面使用 `readSidebarOpen(cookie)` 为 `ControlShell` 提供首屏状态，SSR 和 Flight 使用相同的值。首次水合沿用服务端快照。站内导航新挂载外壳时读取最新 Cookie 作为初始值，保留请求期间用户手动切换的状态。设置副菜单独立于主导航。窄屏使用抽屉，按 Ctrl+B 或 ⌘B 可以切换。侧栏固定展示带 `panels-top-left` 图标的「编排」，随后按顺序展示服务发布的一级链接和折叠分组。分组的 `children` 显示为二级链接。
- 各服务在一级导航的 `icon` 字段发布 Lucide 图标名，调整图标时递增后台导航的 `revision`。侧栏支持 `file-text`、`file-user`、`folder-open`、`frame`、`gamepad-2`、`layout-grid`、`notebook-pen`、`settings` 和 `users`。省略 `icon` 或名称未登记时，显示原有默认图标。
- 控制台把导航条目渲染为 `/control/{namespace}/{...paths}`。例如 `blog` 发布 `posts/drafts` 后，用户访问 `/control/blog/posts/drafts`。Gateway 将请求交给 `control`，Admin 校验管理员身份和导航发布记录，再调用 `blog` 的 `view.posts.drafts`。目标服务渲染 Flight，浏览器保留原始后台 URL。
- 侧栏底部显示当前登录账号的头像、昵称和邮箱。菜单沿用 sidebar-07 的账号布局，提供「修改个人信息」和「退出登录」。资料入口打开 `/user-center/profile`。退出入口打开确认弹窗，确认后才调用 Auth Center 撤销当前会话。确认框默认聚焦「取消」，退出失败后可重试，关闭确认框后焦点回到账户菜单。
- 发布服务可在自己的 RSC 构建中从 `@9z/admin-server/layout` 导入 `ControlShell`。页面鉴权后，传入站名 `siteName`、当前会话的 `account`、通过 `listAdminNavigation()` 读取的后台导航、前台导航快照 `frontNavigation`、用 `readSidebarOpen(cookie)` 得到的 `sidebarOpen`、当前页面的绝对路径（不含查询参数）、标题和正文。发布服务以自己的 RSC 目标输出完整页面。
- 左上角「站点」菜单首先显示「首页」，随后按首页顺序列出各服务发布的前台链接，排除 `control` 服务和仅提供 RSC 区块的条目。每个链接在新标签页打开。编排复用现有前台快照，保留画布上的完整导航。其他后台页通过 `optionalFrontNavigation()` 读取快照，Home RPC 不可用时菜单仍保留「首页」。
- 空快照撤回该服务的导航条目。业务服务负责判断具体资源的访问权限。

### 后台分页

`@9z/admin-server/pagination` 的 `AdminPagination` 由各服务在自己的 RSC 视图中使用。传入 `label`、`total`、`page`、`pageSize` 和带筛选条件的列表地址 `target`。页码链接保留筛选，更改每页条数回到第 1 页。弹层中的局部列表传入 `onPageChange` 代替 `target`，翻页不改变所在页面的地址。

### 设置

[设置服务](../configs-server/README.md) 发布一级「设置」，Admin 按通用导航协议授权并转发 `/control/configs/settings`。公开外壳的 `secondary` 插槽用于紧邻主导航显示服务自己的目录。配置保存与分发由设置服务处理。

### 首页编排

在 `/control/overview` 双击画布中的正文就地编辑。站名和页脚使用 Home 返回的只读快照，保存编排只提交区块与布局版本。触屏可以单击，键盘可按 Enter 开始编辑。单行文本按 Enter 完成，多行文本用 Ctrl 或 ⌘ 加 Enter 完成，Esc 取消。「添加内容」提供站点介绍、标题、段落、图片、链接、分栏和已发布的服务区块。导航链接由发布服务维护。

「站点介绍」默认插入顶部，可以整行拖动、上移、下移或移除，只允许添加一次。点击来源链接或操作菜单的「前往站点设置」，在新标签页进入 `/control/configs/settings`。成功保存后，同源编排页更新展示内容，保留未提交的布局和手写区块。没有标语、描述、公开邮箱或社交链接时，画布保留设置入口，预览和首页略过空行。

画布、预览和公开首页共用站点图标、站名与胶囊导航。导航按发布顺序排列，空间不足时折叠为菜单。画布和预览使用控制台当前账号，导航和个人资料链接在新标签页打开。退出登录仍从侧栏发起。

通过手柄拖拽排序，也可聚焦手柄按空格、方向键和空格，或使用区块菜单移动。将普通区块拖到另一块的左右边缘可组成分栏。每行支持 2～4 栏，列宽可以选择预设或拖动分隔线调整。栏内可以添加和移动普通区块。减少栏数时多出的内容按顺序移到最后一栏。「拆为单行」按栏依次展开。移空一栏后自动收起该栏，只剩一栏时还原为单行。窄屏按栏纵向排列，保留原比例。

服务区块由各服务发布 RSC 目标，始终独占一行。超级管理员可以添加、排序和移除整个区块。进入编排时并行读取发布方的[只读预览](../home-shared/README.md#服务区块预览)。画布和预览用共享组件展示列表、图片或视频网格、分组卡片。服务区块没有可见内容时保留编辑位置。两处使用同一份数据，未能取得时保留名称和来源提示。正文与前台使用相同的首节标题、分栏比例和分隔线。服务撤回的区块保留原位置，公开首页隐藏它。

编辑和预览只改变当前页面的草稿。「保存」向 `PUT /-/control/overview` 发送完整布局及读取时的 `revision`。Admin 重新检查同源、Web 会话和当前超级管理员权限，校验布局后调用 Home 的 `navigation.home.save`。成功返回新修订号并立即生效。无会话返回 401，无权限或跨站请求返回 403，内容不合法或新增的区块已撤回返回 400，版本冲突返回 409。冲突后保留当前草稿供核对，刷新后才能基于最新版本继续修改。

### 页面错误

Admin 通过 `src/http/admin-page-error.ts` 和 `src/views/page-error.tsx` 返回实际状态与 Flight。管理员访问已发布但无权的业务页面，目标服务拒绝后，Admin 关闭下游错误流，在控制台外壳内显示 403，保留原地址和菜单。各服务独立校验其页面和 API 权限。Admin 不向其他服务逐个探测访问权。

### 构建外壳

运行 `pnpm build` 或 `pnpm --filter @9z/admin-server... build` 时，Admin 先删除本包的 `dist/`，再将控制台外壳和错误页构建为同一份独立 RSC 产物的两个入口。每次构建使用新的 ID，产物位于本包 `dist/rsc/<buildId>`。构建完成后写入 `dist/rsc-publication.json`，记录渲染服务 `control` 和产物相对于该文件的路径。部署时保留该发布文件及对应产物，并确保 Node.js 能解析到 React 和 Ainess 依赖。Gateway 通过 `control` 的[内部 RSC 接口](../rsc-shared/README.md)按需拉取同一版本。

需要单独导出产物时，运行 `pnpm --filter @9z/admin-server build:shell release-1`，可以在构建 ID 后指定输出目录。带构建 ID 的调用保留现有自动发布文件。

构建完成后运行 `pnpm --filter @9z/admin-server pack`，在同一工作树内依次执行构建和打包。`prepack` 校验 `dist/rsc-publication.json` 引用的 RSC 产物，并只收录该目录。

## 验证

在仓库根目录运行 `pnpm test`。后台的集成测试使用本地 `redis-server` 可执行文件，启动真实 Ainess Registry 和 Config Center，验证两个实例共享导航、未登录跳转和权限拒绝，并使用已发布的 RSC 产物从 `view.overview` 的 Flight 渲染侧栏、面包屑和首页编辑器。Gateway 浏览器测试覆盖编辑、预览、保存和首页回读。
