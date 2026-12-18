# 授权中心

`@9z/auth-center-server` 独立运行，通过 Ainess Micro 对内提供授权服务，Registry 服务名为 `auth-center`。用户中心保留登录、注册、个人信息和找回密码的浏览器入口，负责验证账号身份。授权中心管理 Redis 中的续接状态、Web 会话、OAuth 客户端和委托授权。

## 授权适配器

| 统一出口 | 适配器扩展方法 | 执行结果 |
| --- | --- | --- |
| `check(request)` | `checkState`、`checkReturn` | 从请求读取当前凭证，返回可继续授权或需要登录，并携带已校验的场景参数。 |
| `applyAuthorization(params, context)` | `applyInput`、`applyReturn` | 把参数变为授权命令，由授权中心执行，再提供统一的授权结果。只有可信认证身份可以进入此步骤。 |
| `buildResponse(result)` | `responseReturn` | 把结果转换成 HTTP 状态、响应头及响应体。Web 会把新会话写入 HttpOnly Cookie。 |
| `logout(request)` | Web 适配器实现 | 撤销请求 Cookie 对应的会话，生成清除 Cookie 和站内跳转的响应。 |

继续页和授权页读取 `@9z/home-shared/site-brand` 的站名与标题分隔符，使用本机订阅快照生成页面标题。站点地址不参与授权来源校验。

Web 授权从 `GET /auth-center/start?scene=web&returnTo=%2Ffavorites` 开始。`scene` 指定应用已装配的场景，默认应用提供 `web` 和 `mcp`。`returnTo` 可省略，默认回首页。已停用的 `/~` 页面地址也会回到首页。授权中心读取当前请求的 Cookie。有效会话直接进入 `/auth-center/continue`，显示「已登录」。访客收到绑定浏览器的登录 Cookie，并带着本次挑战进入用户中心。邮箱密码验证通过后，用户中心提交本次已验证的身份，授权中心消费挑战并签发会话。直接访问继续页时，过期会话会回到授权入口。

用户点击「继续」后才去已校验的站内目标。可选的页面说明与按钮文案由场景适配器提供。

`createAuthCenterApp(address, options)` 可通过 `authorizationStarts` 装配其他场景的 HTTP 入口，并通过 `loginEntry` 指定 Web 登录页及登录提交范围。场景处理器从原始请求中读取自己的参数，并返回 Gateway 页面响应。

登录续接绑定到发起浏览器，15 分钟过期并只允许成功消费一次。Web 会话签发后固定 7 天过期。密码重置成功会撤销该账号的旧会话和先前验证的登录凭据。普通 Web 继续页不显示权限选择。

Gateway 通过 `view.start` 和 `view.continue` 调用授权页面，对应 `src/controllers/start.rsc.ts` 和 `src/controllers/continue.rsc.ts`。开始页返回重定向，继续页返回重定向或直接流式传输 RSC。登录续接 Cookie 的路径是 `/-/user-center`，完成登录后清除。

## MCP 授权

[协议和接入步骤](../../docs/mcp-oauth.md)由 `@9z/mcp-shared` 提供。应用注入 `mcpSettings` 读取 `gateway.mcp.origin`。Gateway 和 Auth Center 使用同一值。只有携带有效请求引用和浏览器绑定的 `scene=mcp` 进入同意页。

Auth Center 从 User Center 获取当前账号及可委托权限。客户端指定 `scope` 时仅展示申请范围内的可委托权限，省略时展示全部可委托权限。首次只预选普通权限。再次授权仅恢复上次同意且仍可选的权限，省略 `scope` 时高风险项仍需手动勾选。

应用通过 `@9z/mcp-shared` 的 `mcpOAuth` 自动挂载内部 `mcp.oauth`。`models.oauth.protocol` 负责动态注册、请求准备、决定、换码、刷新和撤销。`authorization.access` 独立校验凭证与操作范围。两者都不在 HOM 清单公开。MCP 启动时由服务端绑定登录后的续接地址，Web 会话组件只保存和恢复续接信息。授权页通过 `users.consent` 一次读取邮箱与可用权限。Redis 内按客户端与资源分槽，授权再按用户隔离。请求 10 分钟，码 60 秒，访问 1 小时，授权与刷新最长 30 天。注册与授权均有期限，Redis 数据丢失时需要重新注册、授权。禁用或重置密码同时使原 Web 与委托凭据失效。账号撤销标记保留 30 天加 15 分钟，标记到期不影响重置后新建的有效授权。

## Web 会话的域名

一键初始化时，`9z setup` 调用 `auth-center-server setup --init`，已有 `auth-center.config.yaml` 时直接跳过。

运行 `auth-center-server setup` 或 `9z setup @9z/auth-center-server` 编辑本机 `~/.registry/configs/auth-center.config.yaml`。第一次选择不启用共享时无需创建文件。关闭已有共享时只移除 `web.cookieDomain`。MCP 来源由 Gateway 配置。

默认使用 `__Host-9z_session`，Cookie 只发送给签发它的主机。本机开发无需配置共享域名。若主域和子域由同一站点管理，可在配置中心设置父域并重启所有 Auth Center 实例。

```yaml
# auth-center.config.yaml
web:
  cookieDomain: zlooks.cn
```

填写裸域名，省略协议、端口、路径和前导点。启用后，授权中心统一签发、读取和清除 `__Secure-9z_session`，使用 `Domain=zlooks.cn`、`Path=/`、`HttpOnly`、`Secure` 和 `SameSite=Lax`。同一浏览器从任一域名登录后，另一域名的下一次请求使用同一份 Redis 会话。切换配置后需要重新登录。登录挑战以及 MCP 授权流程的临时 Cookie 仍限定在发起主机。

**浏览器会将该 Cookie 发给父域及所有匹配的 HTTPS 子域。** 只有所有子域都可信时才启用。通行密钥的可信来源由[用户中心](../user-center-server/README.md#通行密钥)独立维护，不能限制 Cookie 的发送范围。

## Web 退出

通过 Gateway 调用 `DELETE /-/auth-center/logout?scene=web&returnTo=%2F`，对应 `src/controllers/logout.rpc.ts` 声明的 `logout` HOM Controller。`scene=web` 必填，`returnTo` 接受同站路径，省略时回到首页。请求使用当前会话 Cookie，参数放在查询串。

授权中心撤销当前会话后返回 `200` 和 `{ "ok": true, "redirectTo": "/" }`，并发送 `Cache-Control: no-store` 和按签发时的名称、域及路径清除会话 Cookie 的响应头。共享该会话的域名同时退出，其他设备的独立会话继续有效。会话已失效或 Cookie 缺失时仍返回成功。浏览器请求通过 `Sec-Fetch-Site: same-origin` 验证来源，命令行调用可以直接携带 Cookie。

适配器基类的 `logout()` 统一组装撤销命令、执行场景的撤销操作并规范化响应。Web 场景通过 `logoutInput()` 读取凭证和跳转参数，通过 `logoutReturn()` 生成清除 Cookie 的响应。

## 服务间调用

用户中心使用 Ainess Micro 调用 `auth-center` 的 `authorization.web`，消息和方法名由 `@9z/auth-center-shared` 提供。浏览器和服务端通过 `@9z/auth-center-shared/scene` 共用场景值。

| 操作 | 调用条件与结果 |
| --- | --- |
| `check` | 从请求 Cookie 检查现有会话。已有会话时返回「已登录」页地址，访客收到继续登录所需的凭证。 |
| `inspect` | 校验续接凭证与浏览器绑定，成功返回 `null`。 |
| `apply` | 使用本次提交的已验证身份完成授权，生成 Web 响应。 |
| `identity` | 用请求 Cookie 经 Web 适配器的 `check()` 只读查询会话，返回已验证身份或 `null`。 |
| `readEpoch` | 用户中心在确认密码记录时读取当前凭据标记，并随已验证身份提交。 |
| `revoke` | 提交密码重置前更新凭据标记，撤销指定账号此前的会话和登录凭据。 |

带身份的操作由可信服务在内部网络调用。用户中心从已验证的账号结果构造身份，处理认证失败，并把授权响应转换为 Gateway 的 HTTP 响应。账号相关页面和请求见 [用户中心](../user-center-server/README.md)。

## 启动与配置

先启动 Registry、配置中心与 Redis。授权中心订阅全局 `redis.config.yaml`，与用户中心沿用同一份配置。`REGISTRY_HOST` 和 `REGISTRY_PORT` 用于定位 Registry。Micro 按 Ainess 约定使用 `MICRO_HOST` 或自动选择监听地址，端口由系统分配。

```sh
pnpm --filter @9z/auth-center-server... build
pnpm --filter @9z/auth-center-server start
```

页面产物随包交付，Gateway 从匹配版本的 Auth Center 实例按需拉取。启动命令默认读取 `~/.registry/.env`，可用 `--env-file` 指定路径。启动成功后服务登记到 Registry。停机时 Ainess 先注销并关闭 Micro 监听，再释放 Redis 和 Registry 连接。 [Gateway RSC 发布流程](../gateway-server/README.md#rsc-发布)

## 验证

构建后运行 `pnpm --filter @9z/auth-center-server test`。存储测试默认启动隔离的单节点 Redis。设置 `AUTH_CENTER_TEST_REDIS_NODES` 为本机 Redis Cluster 的逗号分隔端口即可测试集群。Registry 服务发现、TCP 调用与 Gateway 的端到端测试在用户中心包执行。
