# 用户中心

`@9z/user-center-server` 以 `user-center` 登记到 Registry，经 Gateway 提供登录、注册、完善资料和找回密码。四页采用同一套表单样式，页内链接负责跳转。

| 页面 | 路径 |
| --- | --- |
| 登录 | `/user-center/login` |
| 注册 | `/user-center/register` |
| 完善资料 | `/user-center/profile` |
| 找回密码 | `/user-center/forgot-password` |

表单通过 Gateway 提交到 `POST /-/user-center/{页面路径后缀}`。页面和表单提交按相同的路径后缀进入同一个声明为 HOM Controller 的 RPC，例如 `login` 对应 `src/controllers/login.rpc.ts`。Controller 按共享协议中显式携带的入口种类返回页面或 API 响应。表单操作成功返回 `{ "ok": true }` 及操作结果，业务失败包含 `error` 和适用时的 `field` 或 `code`。

注册和找回密码的发码操作在响应头 `Retry-After` 中返回等待秒数。注册发码成功和触发频率限制时，返回 Redis 记录的剩余时间。找回密码发码成功时，已注册和未注册的邮箱返回相同的响应和等待秒数。

Web 登录入口为 `/auth-center/start?scene=web`，可携带站内目标 `returnTo`。授权中心检查会话，已登录时进入续接页，需要登录时跳到 `/user-center/login` 并携带 `loginChallenge`。授权中心暂不可用或超时时，直接打开用户中心登录页仍可显示表单。

登录页使用授权入口提供的 `loginChallenge` 提交邮箱和密码。直接打开未带挑战的登录页时，仍以 `{ "scene": "web", "params": { "returnTo": "/..." } }` 发起原有授权检查。密码错误时可继续当前请求。请求失效时返回 `409` 和 `login_expired`，重试会带着目标地址回到授权入口。完成授权后，浏览器按 `redirectTo` 前往续接页。默认目标为首页。 [授权中心](../auth-center-server/README.md)

注册或登录时如果昵称尚未填写，用户中心会签发 15 分钟的资料补全凭证，通过只发往资料接口的 HttpOnly Cookie 交付。页面把响应 ETag 保存在 URL 片段，提交时通过 If-Match 绑定表单和凭证。注册后的资料补全完成后显示登录入口。登录后的资料补全还会提交原 `loginChallenge`，保存成功后进入授权中心的续接页。Web 会话由独立运行的授权中心管理。

Web 会话和资料补全凭证使用 Secure Cookie。浏览器在 HTTPS 下接收这些 Cookie，本地 HTTP 的处理取决于浏览器。

资料已保存但授权服务暂时无法续接时，页面显示保存成功，并引导用户重新登录。密码重置在提交新密码前撤销旧会话。撤销失败时数据库回滚，可用同一份有效验证码重试。

## 配置

服务使用全局的 `redis.config.yaml` 和 `typeorm.config.yaml`。初次配置独立的 PostgreSQL 空库时，可以开启 `synchronize` 由实体初始化表。修改该选项或切换启用了它的数据源时重启进程。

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

登录、注册、补全资料和找回密码共用 `@9z/ui-shared` 的 shadcn/ui 表单、操作和反馈组件。构建在发布 RSC 前编译 Tailwind，扫描用户中心视图和共享组件。样式随账号页面的客户端模块发布。

从工作区根目录执行 `pnpm build`，Gateway 会纳入用户中心的 RSC 发布产物。启动 Registry 和配置中心后，分别运行 `pnpm --filter @9z/auth-center-server start`、`pnpm --filter @9z/user-center-server start` 和 `pnpm --filter @9z/gateway-server start`。各服务沿用 `~/.registry/.env` 或显式传入 `--env-file`。用户中心退出时停止 Micro，释放 SMTP transport、数据库和 Redis 连接。

`pnpm test` 执行仓库检查。设置 `USER_CENTER_PG_TEST_URL` 时，用户中心集成测试使用临时 PostgreSQL schema，启动 Gateway、Registry、配置中心、Redis 和测试 SMTP，并验证四页、邮件、资料和密码重置链路。可通过 `USER_CENTER_TEST_REDIS_NODES` 提供 Redis Cluster 启动节点 JSON 数组，测试默认使用临时单节点 Redis。
