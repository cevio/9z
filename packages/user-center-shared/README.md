# @9z/user-center-shared

用户中心的公开地址契约。`userCenterPagePath` 和 `userCenterApiPath` 生成页面及表单请求地址。`userCenterLoginEntry` 提供登录页面、表单提交路径和挑战跳转，供授权服务装配。

`passkeyPath(action)` 生成服务内路径，`passkeyApiPath(action)` 生成通行密钥 API 地址。个人信息页通过 RSC 获取列表。`PasskeyAction` 限定为 `register`、`rename`、`remove`、`login` 和 `verify`。请求和验证策略见[用户中心](../user-center-server/README.md#通行密钥)。

`userCenterUserForbiddenApiPath` 是超级管理员修改账号禁用状态的 PATCH 地址。登录 API 返回 `userAccountForbiddenCode` 时，登录页面导航到 `userCenterLoginForbiddenPath`。

根入口可用于浏览器。服务端从 `@9z/user-center-shared/users` 导入 `getUserProfile()`，传入 Micro 客户端、`{ userId }` 和可选的调用参数。该函数校验 UUID，支持传入请求的取消信号。

| 调用函数 | RPC 方法 | 返回结果 |
| --- | --- | --- |
| `getUserProfile()` | `users.profile` | 用户 ID、昵称、头像、简介、个人网站及 `level`（仅供展示）。账号不存在时返回 `null`。 |
| `getUserLevel()` | `users.access-level` | 从数据库读取当前等级 0、1 或 2。账号不存在或已禁用时返回 `null`。 |
| `getUserAccount()` | `users.account` | 当前会话本人的邮箱、昵称和头像。会话无效、账号不存在或账号已禁用时返回 `null`。 |
| `adminAccounts()` | `users.accounts` | 仅限当前超级管理员，无权返回 `null`。传 `{ cookie, ids, level? }` 批量查询 1 至 10 个账号，返回 `{ id, nick_name, email }`，昵称可为 `null`。搜索可传 `{ cookie, keyword, after? }` 或 `{ cookie, level, keyword?, after? }`，按 UUID 升序返回每页最多 500 个 `{ id }`。游标为上一页最后一个 ID。关键词匹配邮箱或昵称，指定等级时仅返回该等级的账号。 |

`adminAccounts()` 按查询类型校验响应。批量查询只接受所请求账号的完整摘要，搜索结果须按 UUID 严格递增并位于游标之后。响应不符合契约时抛出 `INTERNAL` 错误。

根入口导出 `userLevels`、`UserLevel` 和 `userLevelApiPath`。服务端用 `getUserLevel(micro, userId, options?)` 获取当前值，再用 `canAccessControl()` 判断后台准入或 `isSuperAdmin()` 判断超级管理员身份。鉴权不采用资料缓存。业务授权由接收请求的服务判断。

用户中心从同一份缓存读取完整资料，未命中时查询 PostgreSQL。无效的 RPC 请求返回 `INVALID_ARGUMENT`。调用方处理 Micro 传输错误。通过根 `pnpm test` 验证跳转和用户查询入口。

`getUserAccount(micro, cookie, options?)` 接收浏览器请求的 Cookie 头，用户中心经授权中心核实会话后读取账号。调用可经 `options.signal` 取消。授权中心不可用或超时分别返回 `UNAVAILABLE` 或 `DEADLINE_EXCEEDED`。

## MCP OAuth

`./scopes` 提供目录、当前权限查询和提交协议。`getUserScopes(micro, userId, candidates?, options?)` 通过 `micro.stream` 读取 `users.permissions` 的分帧响应，返回当前目录数组或 `null`。`getConsentAccount` 用相同输入调用 `users.consent`，从已验证的用户 ID 取得 `{ email, groups }` 或 `null`，供授权页使用。服务端调用透传取消信号。根入口只提供浏览器可用的地址，目录核实和用户绑定由 User Center 管理。 详见[权限与接入步骤](../../docs/mcp-oauth.md)。
