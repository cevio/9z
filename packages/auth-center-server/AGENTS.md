# Auth Center Server

> [!IMPORTANT]
> **严格遵守根指引的文件职责与目录归属规则。** 本包 `src/` 根目录只保留 `app.ts`、`ainess.config.ts` 和 `cli.ts`，分别负责应用装配、读取 Registry 启动配置和提供启动命令。

- 本包独立启动并以 `auth-center` 注册到 Ainess Registry。应用装配连接配置中心、Redis 和 Micro，并挂载授权协调服务。
- `src/protocol/` 维护内部 RPC 契约、场景枚举和共用的授权错误。可信调用方通过 `@9z/auth-center-server/protocol` 复用契约并使用 Ainess Micro 访问。`@9z/auth-center-server/scene` 供浏览器和服务端共享枚举。
- `src/controllers/authorization/web.rpc.ts` 负责 `authorization.web` 的边界校验、请求映射和错误转换。`src/models/web-authorization.model.ts` 提供 Web 授权操作。
- `src/controllers/logout.rpc.ts` 接收 Gateway 按文件路由转发的退出请求。`src/http/logout.ts` 校验来源和查询参数后调用授权 Model。
- `src/controllers/start.rpc.ts` 接收 `/auth-center/start` 的场景及参数，按登录状态重定向。`src/controllers/continue.rpc.ts` 解析 `/auth-center/continue` 的页面请求。`src/controllers/rsc/render.rpc.ts` 提供页面渲染入口。`src/services/continuation-view.service.ts` 加载发布产物，`src/views/` 维护继续页和产物标识。
- `src/services/auth-center.service.ts` 协调授权。`src/adapters/` 定义统一授权出口、Web 参数校验及响应转换。`src/stores/web-store.ts` 管理 Redis 续接状态、会话、过期和撤销。
- 用户中心完成账号验证并通过内部 RPC 提交可信身份。用户 ID 和认证时间由用户中心服务端生成。会话凭证通过 Cookie 交付。资料补全沿用原浏览器和原认证身份。
- `readEpoch` 和 `revoke` 管理 Web 认证证明的 Redis 凭据标记。会话与续接使用标记区分密码重置前后的认证。`identity` 返回已验证身份。
- 测试覆盖 Registry 登记、Micro 调用及停机注销，通过用户中心的 Gateway 集成测试覆盖浏览器入口。涉及 Redis 的改动在单节点和集群验证。
