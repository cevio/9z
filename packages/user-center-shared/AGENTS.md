# 用户中心共享入口

- 本包提供用户中心命名空间、公开页面、表单和通行密钥操作地址、授权登录跳转描述。URL 形状复用 Gateway 的公开路径函数。
- `./users` 提供内部用户查询的 RPC 契约和调用函数。用户资料读取使用资料缓存。鉴权通过 `getUserLevel()` 实时查询账号等级。用户中心管理等级和 MCP 绑定，领域内的授权规则和数据归相应服务。
- 已登录账号的昵称、头像和邮箱由 `getUserAccount()` 查询。User Center 通过 Auth Center 验证传入的浏览器会话，只返回该会话本人的信息。
- 用本包测试检查查询契约，通过根 `pnpm test` 验证实际入口。

- `./scopes` 的 `scopeId`、`scopeNamespace` 及 `groupScopes` 统一约束目录和 MCP Controller 的权限标识与归属。该入口提供目录、当前权限查询和提交协议。`getConsentAccount` 用相同输入调用 `users.consent`，从已验证的用户 ID 取得 `{ email, groups }` 或 `null`，供授权页使用。服务端调用透传取消信号。根入口只提供浏览器可用的地址，目录核实和用户绑定由 User Center 管理。
