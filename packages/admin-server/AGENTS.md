# 控制台服务

- 以 `control` 为 Registry 服务名。`src/app.ts` 装配应用，`src/ainess.config.ts` 是 Ainess CLI 启动入口。Redis 从共享的 `redis.config.yaml` 读取。
- 本包拥有后台导航、首页编排和 RSC 外壳。导航 Model 负责 Redis 快照读写和修订规则。Micro Controller 负责边界解码、Model 调用编排和返回编码。
- `src/controllers/` 由 Ainess Loader 装配。`*.rsc.ts` 或 `*.rsc.tsx` 提供 `view.*` 流式页面，`*.rpc.ts` 提供数据 RPC。`overview.rsc.ts` 为 `view.overview` 渲染首页编排页。`overview.rpc.ts` 通过公开 HOM 接收布局保存请求，重新校验超级管理员权限。服务提供的 RSC 区块只能整块编排。
- 应用为全部后台页面注册 `src/http/admin-page-access.ts`。页面开始渲染前，Admin 通过授权中心验证 Web 会话，通过用户中心实时读取 `level`。0 无后台外壳，1 和 2 允许进入已发布路径。编排页面和保存操作仅限 2。对具备后台准入资格的账号，已发布页面的 403 由 Admin 在完整外壳内展示，不请求受限内容。
- 后台导航协议从 `@9z/admin-shared` 导入。内部导航方法 `navigation.list`、`navigation.publish` 分别由 `src/controllers/navigation/` 中的文件定义。侧栏固定展示「编排」，其余条目来自已发布快照，链接使用 `/control/{namespace}/{...paths}`。Admin 页面作用域在管理员鉴权后校验发布记录，并把请求交给目标服务的页面方法。
- `src/http/admin-page-error.ts` 负责已装配后台页面的错误响应。Admin 复用已加载的 RSC 渲染器生成错误页 Flight，Gateway 按响应状态转发。
- `src/views/` 放控制台布局、导航、首页编辑器和错误页组件。控制台通过 `@9z/ui-shared` 的 Radix UI 组件对齐 New York `sidebar-07`，站点菜单、导航数据和账号操作由本包提供。`control-overview.tsx` 在 `control-shell.ts` 的共享外壳内装配首页编辑器。`scripts/` 将编排页和错误页构建为同一份 RSC 产物的两个入口。Cordis 外壳服务在启动时读取 `dist/rsc-publication.json`。Micro 就绪后通过 `@9z/home-shared` 向 Home 发布「后台」入口。
- `@9z/admin-server/layout` 提供后台外壳的构建入口。发布服务在自己的 RSC 页面中装配外壳，将当前会话的账号摘要、导航快照、当前页面路径、标题和业务正文传给 `ControlShell`。发布服务负责页面鉴权、数据和渲染目标。外壳使用用户中心的个人资料入口和授权中心的退出操作。
- 连接和监听器交给 Ainess 管理。Redis Model 使用单键 Lua 原子提交修订号和快照，导航读取走主节点。
- 变更配置、路由与 RSC 挂载时用真实 Registry、Config Center、Redis 和 Micro 验证。联调入口与路径见 README。
