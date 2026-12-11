# @9z/user-center-shared

用户中心的公开地址契约。`userCenterPagePath` 和 `userCenterApiPath` 生成页面及表单请求地址。`userCenterLoginEntry` 提供登录页面、表单提交路径和挑战跳转，供授权服务装配。

`userCenterUserForbiddenApiPath` 是管理员修改账号禁用状态的 PATCH 地址。登录 API 返回 `userAccountForbiddenCode` 时，登录页面导航到 `userCenterLoginForbiddenPath`。

根入口可用于浏览器。服务端从 `@9z/user-center-shared/users` 导入 `getUserProfile()`，传入 Micro 客户端、`{ userId }` 和可选的调用参数。该函数校验 UUID，支持传入请求的取消信号。

| 调用函数 | RPC 方法 | 返回结果 |
| --- | --- | --- |
| `getUserProfile()` | `users.profile` | 用户 ID、昵称、头像、简介、个人网站及 `is_admin`。账号不存在时返回 `null`。 |
| `getUserAdminStatus()` | `users.admin-status` | 从数据库读取当前管理员权限。账号不存在或已禁用时返回 `false`。 |
| `getUserAccount()` | `users.account` | 当前会话本人的邮箱、昵称和头像。会话无效、账号不存在或账号已禁用时返回 `null`。 |

用户中心从同一份缓存读取完整资料，未命中时查询 PostgreSQL。无效的 RPC 请求返回 `INVALID_ARGUMENT`。调用方处理 Micro 传输错误。通过根 `pnpm test` 验证跳转和用户查询入口。

`getUserAccount(micro, cookie, options?)` 接收浏览器请求的 Cookie 头，用户中心经授权中心核实会话后读取账号。调用可经 `options.signal` 取消。授权中心不可用或超时分别返回 `UNAVAILABLE` 或 `DEADLINE_EXCEEDED`。
