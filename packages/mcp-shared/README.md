# @9z/mcp-shared

由提供服务在 controllers 目录声明单个工具、资源或提示词，应用用 Ainess Loader 一次装配。Gateway 从配置中心取得公网地址后挂载协议适配器。授权服务通过公开协议接收 OAuth 操作。

接入、权限和验证步骤见 [MCP OAuth 方案](../../docs/mcp-oauth.md)。

## 公开入口

| 入口 | 作用 |
| --- | --- |
| `@9z/mcp-shared` | `defineMCP` 声明单个 Controller。`mcpControllers` 装配 Ainess Loader 并自动提供 `mcp.route` 和 `mcp.provider` 两个内部 RPC。`mcpOAuth` 为授权服务自动提供内部 `mcp.oauth`。`loadMCP` 可用于单独验证目录 |
| `./protocol` | OAuth 命令与响应、Provider 描述及双向 RPC。`oauthClient(micro, service)` 和 `callProvider` 传递调用信号 |
| `./http` | `createEndpoint(origin, micro, send, verify, resolve)` 支持注入 OAuth、验权与路由回调。Gateway 使用 `createMicroEndpoint(origin, micro, discovery)` 统一装配，返回路径匹配、Fetch、Node 适配器和 `close()` |
| `./paths` | HTTP 端点路径 `mcpPaths` 和受保护资源地址 `mcpResource(origin)`，可供授权表单使用 |
| `./config` | `mcpSettings(namespace)` 从应用指定的配置空间读取 `mcp.origin`。Gateway 配置命令和订阅共用 `mcpOrigin` 校验。配置值需包含协议和主机，开发回环可使用 HTTP |

Controller 使用 `kind`、`name`、`scope`、`description`、Zod 对象 `input` 和 `handle(input, { ctx, caller, signal })`。资源还需 `uri`。权限标识和所属服务的解析复用 `@9z/user-center-shared/scopes`，由服务自行提供目录。默认导出不合法、名称或 URI 冲突、跨服务权限声明会阻止装配。Loader 随服务生命周期释放，HTTP 宿主停机时等待 `close()`。列举能力时，未提供 `mcp.provider` 的服务没有可列举项。传输失败和调用错误向上报告。写请求失败不自动重放。

应用使用 `microWithRegistry()`，将 `mcpControllers` 放入 `publicHOMControllers` 的 `inject`。`mcpControllers` 在加载成功后提供 `microServices`，通过 `provideInternalMethods` 在监听前合并两个内部方法，均不进入 `hom.list`。同名手写 RPC 会导致启动失败。各服务按资源在 `src/controllers/(mcp)/<资源>/` 编写 `*.mcp.ts`，例如 Blog 的 `src/controllers/(mcp)/posts/list.mcp.ts`。服务名和按类型、名称或 URI 生成的内部路由随 `microListener` 注册和下线。直接调用时只查相关登记，各副本通过 `mcp.route` 返回相同的名称和权限才允许继续验权。Gateway 使用同一条路由调用 `mcp.provider`，仅在列举时按服务名查询。新旧副本共存期间，只有登记该操作的实例会接到调用。业务服务只收到本次需要的权限。详见[接入顺序](../../docs/mcp-oauth.md#13-编写-mcp-controller)。

从工作区构建后运行 `pnpm --filter @9z/mcp-shared test`，使用官方 SDK 客户端验证协议。生产宿主、Redis Cluster 和 Chrome 另由 Blog 的整站测试覆盖。

授权服务独立装配 `mcpOAuth(create, inject)`，由 `create(ctx)` 返回接收 OAuth 命令和取消信号的函数。把 `mcpOAuth` 加入 `publicHOMControllers` 的 `inject`。本包校验请求并转换 RPC 数据，授权服务执行授权和存储逻辑。仅提供 OAuth 的服务保留自己的 Micro 服务名，无需装配工具 Loader。
