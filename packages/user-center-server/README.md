# 用户中心

`@9z/user-center-server` 以 `user-center` 登记到 Registry，经 Gateway 提供登录、注册、个人资料编辑及找回密码。账号页面复用同一套界面组件。

| 页面 | 路径 |
| --- | --- |
| 登录 | `/user-center/login` |
| 账号已禁用 | `/user-center/login-forbidden` |
| 注册 | `/user-center/register` |
| 个人信息（需登录） | `/user-center/profile` |
| 找回密码 | `/user-center/forgot-password` |

页面和表单入口都放在 `src/controllers/`。以登录为例，`GET /user-center/login` 对应 `login.rsc.ts`，通过内部方法 `view.login` 由用户中心直接返回 RSC 流。`POST /-/user-center/login` 调用 `login.rpc.ts` 对应的 API 方法 `login`。表单操作成功返回 `{ "ok": true }` 及操作结果，业务失败包含 `error` 和适用时的 `field` 或 `code`。

注册和找回密码的发码操作在响应头 `Retry-After` 中返回等待秒数。注册发码成功和触发频率限制时，返回 Redis 记录的剩余时间。找回密码发码成功时，已注册和未注册的邮箱返回相同的响应和等待秒数。

页面服务通过 `@9z/home-shared/site-brand` 订阅站名和标题分隔符。登录、注册和找回密码复用共享表头，用户列表将站名传给后台外壳。表单和身份验证不依赖站点配置服务在线。

Web 登录入口为 `/auth-center/start?scene=web`，可携带站内目标 `returnTo`。授权中心检查会话，已登录时进入续接页，需要登录时跳到 `/user-center/login` 并携带 `loginChallenge`。授权中心暂不可用或超时时，直接打开用户中心登录页仍可显示表单。

登录页的注册和找回密码链接支持 RSC 导航。离开表单后，原表单的请求结果不会触发页面跳转。返回登录的链接用 `target="_self"` 直接打开授权入口，由浏览器一次完成设置 Cookie 和跟随重定向。资料冲突后的“重新加载资料”也保留整页加载。

登录页使用授权入口提供的 `loginChallenge` 提交邮箱和密码。直接打开未带挑战的登录页时，仍以 `{ "scene": "web", "params": { "returnTo": "/..." } }` 发起原有授权检查。密码错误时可继续当前请求。请求失效时返回 `409` 和 `login_expired`，重试会带着目标地址回到授权入口。完成授权后，浏览器按 `redirectTo` 前往续接页。默认目标为首页。 [授权中心](../auth-center-server/README.md)

密码正确时，User Center 在提交身份前检查 `forbidden`。已禁用账号的登录请求返回 HTTP 403 和 `ACCOUNT_FORBIDDEN`，浏览器进入返回 HTTP 403 的「账号已禁用」页面。密码错误继续使用原有错误。

注册页通过 `POST /-/user-center/register` 发送验证码和创建账号。发码只提交 `email`。注册提交 `nick_name`、`email`、`password` 和 `code`，昵称去除首尾空白后必须为 1 至 80 个字符。验证码通过后，昵称随账号一起写入。成功返回 `{ "ok": true }`，原页显示登录入口并保留站内目标。

`/user-center/profile` 是独立的个人信息页，所有已登录用户均可使用。未登录时服务端重定向到授权中心，登录后续接该页。用户中心通过 `resolveHome` 读取站名和已发布链接，与首页共用 `SitePageHeader` 和 `AccountMenu`。页面从当前会话读取邮箱，只允许修改昵称、头像地址、个人简介和个人网站。头像为空或加载失败时显示默认用户图标。

`POST /-/user-center/profile` 只接受站内会话修改本人的资料。提交 `expectedUserId`、必填的 `nick_name` 及选填的 `avatar_url`、`bio` 和 `website_url`。选填内容留空会清除对应的值。编辑目标以已验证的会话为准，切换账号后提交旧表单返回 HTTP 409。

Web 会话使用 Secure Cookie。浏览器在 HTTPS 下接收这些 Cookie，本地 HTTP 的处理取决于浏览器。

密码重置在提交新密码前撤销旧会话。撤销失败时数据库回滚，可用同一份有效验证码重试。重置密码保留通行密钥，设备丢失时可在个人信息页单独移除对应密钥。

## 通行密钥

在「个人信息 → 通行密钥」添加、重命名和移除密钥。一个账号可保存多把密钥。用户中心用本地 AAGUID 名称表提供初始名称，无法识别时使用简短编号。名称只供辨认，可双击或从菜单修改。移除后该密钥的所有同步副本均无法再登录本站，其他密钥和已登录的会话继续有效。移除本站的绑定不会删除设备或密码管理器上的记录。

站点使用 `user-center.config.yaml` 中的 `passkey.origin`。本机使用 `http://localhost:3000`，部署时填写与浏览器地址栏一致的 HTTPS 来源，包含非默认端口，不含路径或末尾斜线。RP ID 取来源的主机名。未配置时隐藏入口，原有邮箱密码流程可独立使用。更改配置后重启用户中心。

用户中心根据页面请求的 `Host` 与配置来源的主机名和端口决定是否在首屏展示通行密钥。登录页的两种登录方式由 SSR 输出。浏览器接管后检查 WebAuthn 支持情况，设备不支持时仍可用密码登录。操作接口独立检查完整 `Origin` 和同源请求信息。

个人信息页在授权中心确认 Web 会话后，由页面 Controller 并行读取账号、资料、导航和当前账号在该 RP 下的密钥摘要。RSC 仅传递管理用 ID、名称、同步能力、外接密钥标志、添加时间和上次登录时间。SSR 输出两个标签页及列表或空状态，默认展示基本资料。切换标签不另发列表请求。密钥变更按成功响应更新当前列表，重新进入页面时由服务端读取。

下列操作均用 POST 请求 `/-/user-center/passkeys/{操作}`，来源必须与配置一致。除登录外均需有效的 Web 会话和 `expectedUserId`。服务端从会话确定当前账号，页面账号与会话不符时返回 409。

| 操作 | 请求与结果 |
| --- | --- |
| `register` | 获取创建选项，再提交设备返回的凭据。成功返回 `key` 摘要。 |
| `rename` | 提交 `id` 和 `name`。名称去除首尾空白后长度为 1 到 80。 |
| `remove` | 提交 `id`，仅移除当前账号在本站的指定密钥。 |
| `verify` | 提交当前 `password`，或使用已绑定的通行密钥完成验证。成功仅更新当前会话的验证时间记录。 |
| `login` | 两次请求都携带授权中心签发的 `loginChallenge` 和对应的流程 Cookie。成功交由原有 Web 授权流程设置 Cookie 并返回 `redirectTo`。 |

注册、通行密钥验证和登录均先请求 `options`，再在原请求中增加 `challenge` 和 `response`。挑战按来源、用途和会话或登录流程隔离，Redis 中限时保存且只能消费一次。服务端要求设备完成用户验证。登录使用可发现凭据，无需预填邮箱。用户中心校验凭据和账号状态后向授权中心提交身份。密码登录接口保持原有协议。

添加和移除需要最近 5 分钟内的登录或再次验证。返回 403 和 `PASSKEY_VERIFICATION_REQUIRED` 时，页面先调用 `verify` 再继续原操作。设备取消验证时可以重试，登录页仍可使用密码。用户中心的 `user_passkeys` 表保存公钥、凭据标识、签名计数和设备属性，私钥由验证器管理。

## 微服务查询

其他微服务使用 `@9z/user-center-shared/users` 的 `getUserProfile(micro, { userId }, options?)` 读取昵称、头像、简介、网站及 `is_admin`。用户不存在时返回 `null`。需要识别当前用户时，先用 Auth Center 的 `identity` 验证会话，再使用已验证的用户 ID。

`users.profile` 仅供内部 Micro 调用。完整资料由 User Center 使用 `@ainess/ioredis/cache` 按数据源和用户 ID 缓存 24 小时，未命中时由缓存加载器查询 PostgreSQL。资料保存成功后直接刷新缓存，并重新计算 24 小时的有效期。刷新失败时记录错误。手工改库或刷新失败时，已有条目按原 TTL 到期。

需要判断管理员权限时，`getUserAdminStatus(micro, userId, options?)` 通过内部方法 `users.admin-status` 读取 PostgreSQL 的当前值。不存在或已禁用的账号返回 `false`。

需要展示当前账号时，`getUserAccount(micro, cookie, options?)` 通过内部方法 `users.account` 读取邮箱、昵称和头像。用户中心通过授权中心核实浏览器会话，只读取该会话本人的账号信息。会话无效、账号不存在或账号已禁用时返回 `null`。

内部 `users.accounts` 经授权中心验证会话并在数据库核验当前管理员。其他服务通过 [adminAccounts](../user-center-shared/README.md) 搜索匹配的账号 ID 或按当页 ID 批量读取邮箱。该方法不对浏览器开放。

## 后台用户列表

User Center 在 Micro 就绪后向 Admin 发布一级「用户」链接，使用 `users` 图标，直接打开用户列表。访问 `/control/user-center/users/list` 时，Admin 鉴权后调用 User Center 的页面方法 `view.users.list`。用户中心通过[设置服务](../configs-server/README.md)发布并订阅 `user-center.users`。列表默认按注册时间倒序，每页 20 人。可在设置中修改默认人数或改为最早注册、昵称升序，下一次查询生效。列表复用 `@9z/admin-server/pagination`，`page` 从 1 开始，`limit` 可临时指定每页 1 至 100 人，省略时读取用户中心设置。名片显示头像、昵称、邮箱、角色、账号状态和注册时间，当前账号标记为「我」。名片和账号管理弹窗中的头像缺失或加载失败时，统一显示默认用户图标。

User Center Controller 校验后台入口地址和当前 Web 会话，将验证后的身份交给 Model。Model 在查询用户数据前校验当前 `is_admin`。页面在构建时复用 `@9z/admin-server/layout`，由 User Center 返回自己的 Flight。未登录时跳转授权中心，已登录的普通用户收到 403。

用户列表通过 `PATCH /-/user-center/users/forbidden` 提交 `{ "userId": "目标账号的 UUID", "forbidden": true }`，恢复时提交 `false`。接口从当前 Web 会话取得操作者，Model 校验当前管理员权限并拒绝管理员禁用自己。禁用时由 Auth Center 撤销目标账号的现有会话和登录证明。撤销失败会回滚状态变更，恢复后用户须重新登录。

点击名片右上角的「管理账号」按钮打开弹窗，按需读取该用户的权限，可以重新读取或保存权限。管理其他账号时可选择「禁用账号」或「恢复账号」，确认后名片和弹窗立即同步状态，提交失败时恢复原状态并显示错误。

## 配置

服务使用全局的 `redis.config.yaml` 和 `typeorm.config.yaml`。初次配置独立的 PostgreSQL 空库时，可以开启 `synchronize` 由实体初始化表。修改该选项或切换启用了它的数据源时重启进程。

后台权限依赖 PostgreSQL `users.is_admin`，列定义为 `boolean NOT NULL DEFAULT false`。升级时，启用 `synchronize` 的部署由 TypeORM 在用户中心启动时补齐该列。关闭 `synchronize` 的部署需先走数据库迁移流程，在 `typeorm.config.yaml` 指定的数据库和 schema 内补齐该列，再启动新版用户中心。新建账号和升级时补列的现有账号默认为普通用户。管理员权限变更后，下一次后台请求直接读取数据库中的当前值。

`users.forbidden` 同样定义为 `boolean NOT NULL DEFAULT false`。TypeORM 同步或部署流程补齐列后，现有账号和新建账号都默认未禁用。

```yaml
# typeorm.config.yaml
type: postgres
host: 127.0.0.1
port: 5432
username: postgres
password: example-database-password
database: personal_website
installExtensions: false
synchronize: true
```

发信配置和用于保护验证码的密钥由用户中心读取。服务实例使用同一个密钥。可通过 `openssl rand -hex 32` 生成。以下是 465 端口直连 TLS 的配置方式，账号和密码使用 SMTP 服务商发放的凭据。

```yaml
# user-center.config.yaml
passkey:
  origin: "http://localhost:3000"
verification:
  secret: replace-with-a-random-secret-at-least-32-characters
smtp:
  host: smtp.example.com
  port: 465
  tls: tls
  username: accounts@example.com
  password: example-smtp-password
  from:
    name: ZLOOKS
    address: accounts@example.com
```

使用 587 端口时，将 `tls` 配置为 `starttls`。集成测试的本地邮件接收器使用 `none`。应用启动时读取 SMTP 与验证码密钥，变更后重启服务。

## 构建和验证

登录、注册、个人信息和找回密码共用 `@9z/ui-shared` 的 shadcn/ui 表单、操作和反馈组件。构建在发布 RSC 前编译 Tailwind，扫描用户中心视图和共享组件。样式随账号页面的客户端模块发布。启动时 `userCenterView` 加载一次发布的 RSC 构建，分别绑定账号页 `account` 和后台用户列表 `admin-users`。

从工作区根目录执行 `pnpm build` 后，各服务通过自己的 `dist/rsc-publication.json` 加载包内构建并按 [Gateway RSC 发布流程](../gateway-server/README.md#rsc-发布) 提供产物。启动 Registry 和配置中心后，分别运行 `pnpm --filter @9z/auth-center-server start`、`pnpm --filter @9z/user-center-server start` 和 `pnpm --filter @9z/gateway-server start`。各服务沿用 `~/.registry/.env` 或显式传入 `--env-file`。用户中心退出时停止 Micro，释放 SMTP transport、数据库和 Redis 连接。

`pnpm test` 执行仓库检查。设置 `USER_CENTER_PG_TEST_URL` 时，用户中心集成测试使用临时 PostgreSQL schema，启动 Gateway、Home、Admin、Registry、配置中心、Redis 和测试 SMTP，验证账户链路、资料缓存、数据源切换、后台导航发布和用户列表授权。本机安装 Google Chrome 时，还会验证注册期间后退、必填昵称、登录返回个人信息、编辑保存和窄屏导航，检查首屏 HTML 与导航 Flight 中的通行密钥摘要，并通过虚拟验证器覆盖多密钥绑定、两种再次验证、登录回跳与密钥移除。可通过 `USER_CENTER_TEST_REDIS_NODES` 提供 Redis Cluster 启动节点 JSON 数组，测试默认使用临时单节点 Redis。

## MCP OAuth

在用户列表维护权限绑定。`users/scopes` 接受管理员 Web 会话的 GET 和 PATCH，PATCH 只返回事务提交的 `{ version, scopes }`，页面另行 GET 刷新目录。目录查询在账号锁外执行，写入时复核管理员和版本。`users.permissions`、`users.consent` 与 `scopes.publish` 仅供内部调用。`users.permissions` 和 `users.scopes` 的聚合响应走 ServerStream，客户端分别用共享权限客户端和 Gateway 的公开清单读取。账号绑定由 PostgreSQL 管理，Registry 反向读取服务目录，Redis 保留最高修订。服务离线暂停有效权限，不能删除绑定。 详见[权限与接入步骤](../../docs/mcp-oauth.md)。
