# @9z/auth-center-shared

授权中心的共享契约。包根提供 `authorization.web` 方法名、各操作输入及结果的编解码。服务器端调用 `requestAuthorization(micro, action, input, signal?)`。登录态为空、业务拒绝、传输失败分别保留为空身份、失败响应和原始异常。Web 和委托凭证的响应格式不合法时抛出 `INTERNAL`。`./scene` 提供场景和授权跳转地址，`./failure` 提供稳定的登录过期错误标识。这两个子入口支持浏览器构建。

Web 登录的 `inspect` 接收 `challenge` 和 `cookie`，验证浏览器绑定后返回 `null`。`apply` 必须同时提交 `flow` 和 `identity`，后者包含用户 ID、验密时间和凭据标记。

本包没有运行时资源。消费服务依赖本包并通过 Micro 调用 Auth Center。通过根 `pnpm test` 验证生产者和消费方的契约。

## MCP OAuth

服务端使用 `./access` 区分缺少 Authorization 和无效凭据。开放委托的 HTTP Controller 调用 `delegatedIdentity(client, values, scope, signal)`，从服务端操作定义取 `scope`。Auth Center 只核对本次操作的委托权限。`accessVerifier(client)` 调用内部 `authorization.access`。传入 `token` 与本站 `resource` 时，可指定 `scope: null` 只核实身份，省略该字段列举有效权限，或传入一项字符串仅核实该操作。凭证失效返回 `null`，有效身份无权限返回空的 `scopes`，传输失败向调用方抛出。`./scene` 提供登录和 MCP 续接地址。禁止客户端覆盖资源和身份。 详见[权限与接入步骤](../../docs/mcp-oauth.md)。
