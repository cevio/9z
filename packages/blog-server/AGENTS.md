# Blog Server

- 本包负责博客数据、内置 Lines 页面和后台的文章、单页、分类、评论、友链五个页面。标签在文章编辑器中创建和选择。跨包操作沿用根指引和 [README](README.md) 中的公开接口。
- `src/entities/` 一张表一个文件。`columns.ts` 只定义通用时间列，`blog.ts` 只收集数据源注册所需的实体。表的字段和关系与[迁移手册](../../docs/blog-migration.md)第 8 节核对。
- `src/controllers/` 的具名路由直接从请求中提取参数，用对应 Model 的输入契约校验，调用 Model 并组装返回值。管理 API 用 `managementApi` 声明 Model 操作、响应投影和所需权限，管理页面用 `managementRecords` 读取列表和详情。共用的请求适配、会话、来源校验、错误映射、Flight 响应和页面作用域放在 `src/http/`。只有文章、独立页、分类、标签的公开 slug 走作用域。
- `src/controllers/rsc/render.rpc.ts` 只向内部 Micro 提供首页“最新日志”区块，使用当前构建的 `latest-posts` 入口和公开文章 Model。区块与导航链接由 Blog 一起发布，是否展示和展示位置由 Home 的已保存布局决定。
- `src/models/` 的 Model 负责资源权限、内容可见性、事务和状态变更。调用上下文只使用 Controller 核实的身份。公开投影排除原始 IP 和 User-Agent。阅读标记的权威记录在 PostgreSQL，Redis 可用时加速去重。
- `src/protocol/` 保存本包复用的输入、输出契约和路径。`views.ts` 由 Model 输出派生页面数据，渲染层不导入 Controller。正文由 HTTP 适配层消费 RPC 输入流。`src/services/` 负责配置订阅、导航发布与 RSC 加载。`src/views/` 负责渲染、交互和样式，管理界面从 `@9z/admin-server/layout` 复用外壳。
- 沿用 `scripts/build-view.ts` 和 `scripts/prepack.ts` 构建并打包同一份发布清单。实际启动、停机、数据库、Redis 集群、Gateway 和 Chrome 验证步骤见 README。服务启动不读取旧库。

- `src/protocol/scopes.ts` 维护文章权限和修订。`scopes.catalog` 与发布任务使用同一目录。`src/controllers/(mcp)/posts/*.mcp.ts` 按资源分组，与 `manage/posts/` 的 HTTP API 共用 Model。目录名不参与工具命名。`mcpControllers` 自动挂载两个内部方法，随 Micro 注册路由。`mcp.route` 核对目标，`mcp.provider` 负责列举及调用。HTTP、MCP 和 Model 复用 `postOperationScopes`，Cookie 管理操作只允许超级管理员。MCP 和 Bearer 委托按授权范围判定，绑定不授予 Web 后台权限。用 `test/website.test.ts` 验证。
