# MCP Shared

- 本包维护 defineMCP、Ainess Loader、内部 Provider 契约、OAuth HTTP 适配和 MCP SDK 入口。业务操作由提供方 Model 执行，凭证和同意记录由授权服务持有。
- `src/routing.ts` 负责内部路由键和副本一致性检查。服务用 `microWithRegistry()` 接入，`mcpControllers` 提供服务名及路由，加载成功后通过 `provideInternalMethods` 自动挂载 `mcp.route` 和 `mcp.provider`。业务服务通过 `publicHOMControllers` 的 `inject` 声明依赖，不再手写这两个 RPC 文件。验证直接调用不依赖事先列举或无关服务，冲突和下线不能误派请求。
- 授权服务使用 `mcpOAuth` 绑定授权回调并自动提供内部 `mcp.oauth`。它不登记工具，不引入业务 Model。授权和提供工具可独立装配。
- 各服务的 MCP 能力按资源放在 `src/controllers/(mcp)/<资源>/`。每个 `*.mcp.ts` 默认导出一个 `defineMCP`，输入使用 Zod 对象。只从公开入口集成。认证、列举与调用均校验授权，不能把 Bearer 透传给业务处理器。
- 用包内 node:test 验证加载、冲突和协议。真实服务与浏览器验证见 docs/mcp-oauth.md。
