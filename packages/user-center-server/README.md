# 用户中心

`@9z/user-center-server` 以 `user-center` 登记到 Registry，经 Gateway 提供登录、注册、完善和修改个人资料及找回密码。账号页面复用同一套界面组件。

| 页面 | 路径 |
| --- | --- |
| 登录 | `/user-center/login` |
| 账号已禁用 | `/user-center/login-forbidden` |
| 注册 | `/user-center/register` |
| 完善或修改个人信息 | `/user-center/profile` |
| 找回密码 | `/user-center/forgot-password` |

页面和表单入口都放在 `src/controllers/`。以登录为例，`GET /user-center/login` 对应 `login.rsc.ts`，通过内部方法 `view.login` 由用户中心直接返回 RSC 流。`POST /-/user-center/login` 调用 `login.rpc.ts` 对应的 API 方法 `login`。表单操作成功返回 `{ "ok": true }` 及操作结果，业务失败包含 `error` 和适用时的 `field` 或 `code`。

注册和找回密码的发码操作在响应头 `Retry-After` 中返回等待秒数。注册发码成功和触发频率限制时，返回 Redis 记录的剩余时间。找回密码发码成功时，已注册和未注册的邮箱返回相同的响应和等待秒数。

Web 登录入口为 `/auth-center/start?scene=web`，可携带站内目标 `returnTo`。授权中心检查会话，已登录时进入续接页，需要登录时跳到 `/user-center/login` 并携带 `loginChallenge`。授权中心暂不可用或超时时，直接打开用户中心登录页仍可显示表单。

登录页的注册和找回密码链接支持 RSC 导航。离开表单后，原表单的请求结果不会触发页面跳转。返回登录的链接用 `target="_self"` 直接打开授权入口，由浏览器一次完成设置 Cookie 和跟随重定向。资料冲突后的“重新加载资料”也保留整页加载。

登录页使用授权入口提供的 `loginChallenge` 提交邮箱和密码。直接打开未带挑战的登录页时，仍以 `{ "scene": "web", "params": { "returnTo": "/..." } }` 发起原有授权检查。密码错误时可继续当前请求。请求失效时返回 `409` 和 `login_expired`，重试会带着目标地址回到授权入口。完成授权后，浏览器按 `redirectTo` 前往续接页。默认目标为首页。 [授权中心](../auth-center-server/README.md)

密码正确时，User Center 在提交身份或发放资料补全凭证前检查 `forbidden`。已禁用账号的登录请求返回 HTTP 403 和 `ACCOUNT_FORBIDDEN`，浏览器进入返回 HTTP 403 的「账号已禁用」页面。密码错误继续使用原有错误。

注册或登录时如果昵称尚未填写，用户中心会签发 15 分钟的资料补全凭证，通过只发往资料接口的 HttpOnly Cookie 交付。页面把响应 ETag 保存在 URL 片段，提交时通过 If-Match 绑定表单和凭证。注册后的资料补全完成后显示登录入口。登录后的资料补全还会提交原 `loginChallenge`，保存成功后进入授权中心的续接页。Web 会话由独立运行的授权中心管理。

直接打开 `/user-center/profile` 时，已登录用户可修改自己的昵称、头像地址、简介和个人网站地址。页面以现有资料为初始值，选填项留空会清除对应的值。浏览器提交同一资料接口，服务从已验证的会话确定保存目标，并用 `expectedUserId` 校验表单仍属于当前账号。带资料补全凭证的访问沿用原流程。未登录且没有补全片段时，浏览器进入授权中心，登录后续接资料页。

Web 会话和资料补全凭证使用 Secure Cookie。浏览器在 HTTPS 下接收这些 Cookie，本地 HTTP 的处理取决于浏览器。

资料已保存但授权服务暂时无法续接时，页面显示保存成功，并引导用户重新登录。密码重置在提交新密码前撤销旧会话。撤销失败时数据库回滚，可用同一份有效验证码重试。

## 微服务查询

其他微服务使用 `@9z/user-center-shared/users` 的 `getUserProfile(micro, { userId }, options?)` 读取昵称、头像、简介、网站及 `is_admin`。用户不存在时返回 `null`。需要识别当前用户时，先用 Auth Center 的 `identity` 验证会话，再使用已验证的用户 ID。

`users.profile` 仅供内部 Micro 调用。完整资料由 User Center 使用 `@ainess/ioredis/cache` 按数据源和用户 ID 缓存 24 小时，未命中时由缓存加载器查询 PostgreSQL。资料保存成功后直接刷新缓存，并重新计算 24 小时的有效期。刷新失败时记录错误。手工改库或刷新失败时，已有条目按原 TTL 到期。

需要判断管理员权限时，`getUserAdminStatus(micro, userId, options?)` 通过内部方法 `users.admin-status` 读取 PostgreSQL 的当前值。不存在或已禁用的账号返回 `false`。

需要展示当前账号时，`getUserAccount(micro, cookie, options?)` 通过内部方法 `users.account` 读取邮箱、昵称和头像。用户中心通过授权中心核实浏览器会话，只读取该会话本人的账号信息。会话无效、账号不存在或账号已禁用时返回 `null`。

## 后台用户列表

User Center 在 Micro 就绪后向 Admin 发布「用户 → 用户列表」，一级「用户」分组使用 `users` 图标。访问 `/control/user-center/users/list` 时，Admin 鉴权后调用 User Center 的页面方法 `view.users.list`。页面按每页 20 条展示用户身份、角色、账号状态和注册时间。「用户」列左侧显示头像，右侧依次显示昵称和邮箱。头像缺失或加载失败时显示默认用户图标。

User Center Controller 校验后台入口地址和当前 Web 会话，将验证后的身份交给 Model。Model 在查询用户数据前校验当前 `is_admin`。页面在构建时复用 `@9z/admin-server/layout`，由 User Center 返回自己的 Flight。未登录时跳转授权中心，已登录的普通用户收到 403。

用户列表通过 `PATCH /-/user-center/users/forbidden` 提交 `{ "userId": "目标账号的 UUID", "forbidden": true }`，恢复时提交 `false`。接口从当前 Web 会话取得操作者，Model 校验当前管理员权限并拒绝管理员禁用自己。禁用时由 Auth Center 撤销目标账号的现有会话和登录证明。撤销失败会回滚状态变更，恢复后用户须重新登录。

用户列表的「禁用账号」开关打开时表示禁用。切换时界面立即更新，提交失败会恢复原状态并在该行显示错误。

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

登录、注册、补全资料和找回密码共用 `@9z/ui-shared` 的 shadcn/ui 表单、操作和反馈组件。构建在发布 RSC 前编译 Tailwind，扫描用户中心视图和共享组件。样式随账号页面的客户端模块发布。启动时 `userCenterView` 加载一次发布的 RSC 构建，分别绑定账号页 `account` 和后台用户列表 `admin-users`。

从工作区根目录执行 `pnpm build` 后，使用各服务自己的 `dist/rsc-publication.json` 按 [Gateway RSC 发布流程](../gateway-server/README.md#rsc-发布) 发布产物。启动 Registry 和配置中心后，分别运行 `pnpm --filter @9z/auth-center-server start`、`pnpm --filter @9z/user-center-server start` 和 `pnpm --filter @9z/gateway-server start`。各服务沿用 `~/.registry/.env` 或显式传入 `--env-file`。用户中心退出时停止 Micro，释放 SMTP transport、数据库和 Redis 连接。

`pnpm test` 执行仓库检查。设置 `USER_CENTER_PG_TEST_URL` 时，用户中心集成测试使用临时 PostgreSQL schema，启动 Gateway、Home、Admin、Registry、配置中心、Redis 和测试 SMTP，验证账户链路、资料缓存、数据源切换、后台导航发布和用户列表授权。本机安装 Google Chrome 时，还会验证注册请求未完成时后退到登录页的行为。可通过 `USER_CENTER_TEST_REDIS_NODES` 提供 Redis Cluster 启动节点 JSON 数组，测试默认使用临时单节点 Redis。
