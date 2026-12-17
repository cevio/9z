# Blog Server

`@9z/blog-server` 通过 `createBlogApp(address)` 创建 Ainess 应用，以 `blog` 登记到 Registry。Blog 自己维护九张业务表，向 Home 发布「博客」链接，向 Admin 发布「博客」分组。内置 Lines 和管理页面由本包独立生成 Flight。

## 访问入口

| 位置 | 地址 |
| --- | --- |
| 博客首页、归档、友链 | `/blog/home`、`/blog/archives`、`/blog/friends` |
| 文章、分类、标签、独立页 | `/blog/posts/{slug}`、`/blog/categories/{slug}`、`/blog/tags/{slug}`、`/blog/pages/{slug}` |
| 后台 | `/control/blog/manage/{resource}`，同页 `?id={uuid}` 读取详情 |

七类公开页面由 Blog 在服务端生成首屏，共用站点导航、账号菜单、博客导航和站点页脚。专栏首页突出第一篇，列表从下一篇开始。文章保留正文标题锚点、相邻文章、相关文章、点赞和评论。按 `Ctrl/Cmd + K` 搜索公开文章。

各页侧栏按顺序展示选定的独立页、分类、标签、最新评论、最新 5 篇文章和按年分组的归档月份。窄屏在主内容下方展开「内容发现」。归档筛选保持单行，窄屏使用图标提交和重置。

后台菜单依次为文章（`posts`）、单页（`pages`）、分类（`categories`）、评论（`comments`）、友链（`friend-links`）。列表、文章搜索和后台归档共用后台分页组件，默认每页 20 条。标题旁和页底显示筛选后的总数。切换每页条数或筛选条件时回到第一页，编辑返回时保留页码和筛选。分类和友链使用弹窗编辑，评论在侧栏审核和回复。

文章和单页共用 CodeMirror Markdown 编辑器。行首输入 `/` 可选格式，眼睛按钮切换预览，宽屏支持分屏。点击保存按钮或按 `Ctrl/Cmd + S` 保存，草稿保存后可单独发布。文章设置和单页设置在侧栏中编辑。文章可选择已有标签，也可填写名称和 Slug，点击「添加标签」立即创建并选中。保存文章后写入标签关联。公开标签页和标签 API 保留。

Admin 校验已发布路径。Blog 使用 Auth Center 确认会话，通过 User Center 查询当前超级管理员状态，并由 Model 判断操作权限。页面入口、数据字段、状态机与延后事项见[迁移手册](../../docs/blog-migration.md)。

默认首页每页 10 篇，分类、标签每页 9 篇。设置具体的每页文章数后三者统一使用该数值。归档每页 10 篇。年份选项覆盖所有公开文章，侧栏最多展示最近 120 个有文章的月份。归档使用 UTC，支持 `year`、`year` 加 `month`，或 `startYear`、`startMonth`、`endYear`、`endMonth` 一起使用。

后台页面用 `page`（从 1 开始）和 `limit`（1 至 100）分页。旧页面的游标链接会提示返回第一页。文章列表的 HTTP API 和 MCP 调用仍用原来的游标。文章支持按 `categoryId`、`status` 筛选，`mode=search&q=…` 搜索或 `mode=archive` 按发布时间浏览。独立页支持 `status` 和 `position`，其中 `position=null` 表示未配置展示位置。评论支持 `postId`、`status` 和 `order`。按标题动态选择文章，选中后以 ID 精确筛选。评论列表和审核抽屉共用所属文章链接，随评论读取文章标题、短链接和发布状态。点击标题在新标签页打开已发布文章的详情，草稿和已归档文章使用后台预览。列表和审核抽屉共用用户中心的公开资料，同一请求内按作者去重。页面只接收作者昵称和头像，昵称缺失时显示「读者」，头像缺失或加载失败时显示默认用户图标。

## 首页可选区块

Blog 向 Home 同时发布“博客”链接和“最新日志”区块，启动时保留当前首页布局。超级管理员在 `/control/overview` 的“添加内容”中选择“最新日志”，排好位置后点击“保存更改”即可展示。

区块使用稳定 ID `latest-posts`。Gateway 通过内部 `rsc.render` 以 `input: { id: 'latest-posts' }` 请求当前构建的该入口。Blog 自行查询最近 5 篇公开文章，按发布时间和 ID 倒序展示标题链接、日期和已填写的摘要。首篇摘要最多显示 5 行，其余各显示 1 行，超出部分以省略号收尾。未填写摘要时省略该行。空列表显示“暂无日志”。点击“全部日志”进入 `/blog/home`。区块不接受外部筛选条件，不能用它渲染管理页面或 Lines 页面。

内部方法 `navigation.home.preview` 按[服务区块预览协议](../home-shared/README.md#服务区块预览)核对区块和构建，与首页共用 `blogPublic.latestPosts`、公开链接投影和列表组件。编排只读公开文章，无需传入读者身份。该方法没有公开 HTTP 入口。

Blog 从 Home 读取已发布的导航。内容与目标构建一致时无需重发。需要切换时，通过 Registry 核实每个 Blog 实例的构建。只有在线实例均为本次构建时才用当前修订号加一发布，首次发布从 1 开始。多个版本并存、无法核实或尚无实例时等待，重试间隔从 1 秒增至最多 10 秒，停机时取消。遇到超时或并发修订冲突先读回核实。升级和回退均可直接安装实现此协议的 npm 包，无需重编旧代码，也不依赖主机时钟或构建 ID 排序。

## 浏览器操作

| 请求 | 请求内容与响应 |
| --- | --- |
| `GET /-/blog/search?q=…` | 查询 2 至 100 字符，`limit` 默认 10，最大 20，返回 `items` |
| `GET /-/blog/comments?slug=…` | 可选 `order=asc` 或 `desc`、`cursor`、`limit`，默认倒序 20 条。回复连同作者资料按 RPC 容量分批，继续读取使用 `nextCursor` |
| `POST /-/blog/comments?slug=…` | JSON 只提交 `content`，成功返回 201 和本人评论，`pendingReview` 表示是否待审 |
| `PUT`、`DELETE /-/blog/likes?slug=…` | 无正文，设置点赞或取消，返回 `liked`、`likeCount` |
| `POST /-/blog/manage/posts/options` | 仅超级管理员会话可用。JSON 可选 `query`（标题包含的文字，1 至 200 字符）、`page`、`limit`。省略关键词列出全部状态的文章。按更新时间、ID 倒序，返回 `page`、`pageSize`、`total` 及 `items`，单项仅含 `id`、`title`、`slug`、`status` |
| `POST /-/blog/manage/{resource}/{action}` | 由超级管理员提交下表中的写操作或检查。创建返回 201，其余成功返回 200。保存后按 ID 重新读取当前状态 |

| 资源 | 操作 |
| --- | --- |
| `posts` | `create`、`update`、`audit`、`publish`、`archive`、`delete` |
| `pages` | `create`、`update`、`publish`、`archive`、`delete` |
| `categories`、`tags` | `create`、`update`、`delete` |
| `comments` | `approve`、`reject`、`reply`、`delete` |
| `friend-links` | `create`、`update`、`enable`、`disable`、`delete` |

文章、独立页的创建和更新，以及文章检查使用 `multipart/form-data`。`fields` 是不含正文的 JSON 字符串，`content` 是单个 UTF-8 Markdown 文件。Gateway 在本机暂存并用 `RpcMode.ClientStream` 发送文件字节。Blog 核对单个文件、长度及 UTF-8 后读取原文，按最多 100 万字符校验。管理列表、完整正文和编辑回填走页面 Flight。检查返回 `publishable` 与 `findings`。其余写操作使用 JSON，字段见[输入契约](src/protocol/inputs.ts)。状态动作和删除提交 `id`，回复另带 `replyContent`，设为 `null` 清除回复。

写请求使用站内同源检查。无效输入或失效游标返回 400，未登录 401，权限不足或来源不符 403，缺失 404，冲突或检查阻断 409，身份服务暂不可用 503。提交结果不明时先重读。当前没有可信客户端地址，匿名访问跳过计数，新评论地址和地区留空。登录阅读按用户和文章滚动去重 24 小时。站点信息来自 Home，文章和单页优先使用自身标题和摘要。

## 后台设置

博客独立发布并订阅 `blog.reading` 与 `blog.friendLinks`，在[设置页](../configs-server/README.md)分别保存。阅读设置控制文章分页、近期评论条数和相关推荐。关闭评论后保留已有评论并禁止新增。默认全部审核，可选直接显示或首次评论审核。首次审核模式下，该用户已有通过审核的评论时新评论直接显示。友链按手动顺序、名称或添加时间排列，可开启名称首字符分组和站点图标。

## 构建与运行

从仓库根目录执行以下命令。页面产物随 Blog 安装包提供。

```sh
pnpm build
pnpm --filter @9z/blog-server start
```

- `start` 和 `blog-server` 共用 Commander 入口，默认加载 `~/.registry/.env`。可通过 `--env-file` 覆盖。使用 `REGISTRY_HOST`、`REGISTRY_PORT`，可选 `MICRO_HOST`。
- 配置中心提供 `typeorm.config.yaml` 的 PostgreSQL 数据源、`redis.config.yaml` 的单节点或 `startupNodes`。Blog 不读取 Gateway 的上传配置。表结构同步只用于明确指定的目标库，生产迁库按手册单独执行。
- 启动实际站点还需 Home、Admin、Auth Center、User Center 和 Gateway。前后台导航在 Micro 就绪后分别发布。停机调用 `running.stop()`，框架排空入口、取消导航发布任务并释放应用资源。Gateway 通过[内部 RSC 接口](../rsc-shared/README.md)按构建 ID 加载同一实例提供的页面产物。
- 从根目录完成构建后可用 `pnpm --filter @9z/blog-server pack` 检查安装包。发布清单只选取本次构建的页面产物。

## 验证

设置 `BLOG_PG_TEST_URL` 指向允许新建和删除独立 schema 的测试 PostgreSQL。默认启动临时 `redis-server`，集群测试用 `BLOG_TEST_REDIS_NODES` 传入隔离 Redis Cluster 的启动节点 JSON 数组。浏览器用例使用已安装的 Google Chrome。

根目录 `pnpm test` 执行 lint、构建、类型检查和测试。已有完整构建时，`pnpm --filter @9z/blog-server test` 可单独验证数据库约束、草稿隔离、并发计数、管理权限、评论、导航、长文和页面交互。未配置测试数据库时这些用例跳过。

## MCP OAuth

`src/protocol/scopes.ts` 维护文章权限和修订。`scopes.catalog` 与发布任务使用同一目录。`src/controllers/(mcp)/posts/*.mcp.ts` 按资源分组，与 `manage/posts/` 的 HTTP API 共用 Model。目录名不参与工具命名。`mcpControllers` 自动挂载两个内部方法，随 Micro 注册路由。`mcp.route` 核对目标，`mcp.provider` 负责列举及调用。HTTP、MCP 和 Model 复用 `postOperationScopes`，Cookie 管理操作只允许超级管理员。MCP 和 Bearer 委托按授权范围判定，绑定不授予 Web 后台权限。用 `test/website.test.ts` 验证。 详见[权限与接入步骤](../../docs/mcp-oauth.md)。

`blog:posts:read` 开放两项读取操作。`blog_posts_list` 与 `POST /-/blog/manage/posts/list` 接受 `{ cursor?, limit?, status?, categoryId? }`，默认取 50 条，返回 `{ items, nextCursor }`。`blog_posts_read` 与 `POST /-/blog/manage/posts/read` 接受 `{ id }`，返回含完整 Markdown 的详情。请求体使用 JSON，日期统一为 ISO 格式。共用 [输出字段](src/protocol/posts.ts) 和 Blog Model。Gateway 根据公开清单中的流式方法声明调用对应操作。
