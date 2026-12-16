# 授权中心共享契约

- 本包定义授权场景、登录续接地址、错误码和公开 Web 授权 RPC 消息及 `requestAuthorization` 客户端。消费服务只决定业务失败如何处理。Auth Center 和调用方共用这些定义。
- `./scene` 和 `./failure` 可在浏览器中使用。包根提供 RPC schema 与编解码。会话、Cookie、Redis 和授权策略由 Auth Center 服务维护。
- 使用根 `pnpm test` 通过提供方与用户中心的真实调用验证契约。工作区构建后通过 `pnpm --filter @9z/auth-center-shared typecheck` 验证类型。

- 服务端使用 `./access` 区分缺少 Authorization 和无效凭据，通过本包的 `authorization.access` 契约查询受限身份。`./scene` 提供登录和 MCP 续接地址。禁止客户端覆盖资源和身份。
