# User Center Server

> [!IMPORTANT]
> **严格遵守根指引的文件职责与目录归属规则。** 本包 `src/` 根目录只放 `app.ts`、`ainess.config.ts` 和 `cli.ts`，分别负责应用装配、读取 Registry 启动配置和提供启动命令。

- 本包拥有邮箱密码登录、注册、注册资料补全及邮箱找回密码。四个 `src/controllers/*.rpc.ts` 入口声明为 HOM Controller，分别承载相应页面及其表单提交，按共享协议中显式携带的入口种类返回页面或 API 响应。
- Model 校验字段并管理 PostgreSQL 用户记录。验证码、频率限制及短效资料补全凭证使用 Redis。SMTP 服务维护邮件配置、传输和发码文案。
- React 界面、样式和样式类型声明放在 `src/views/`。Controller 解释请求、调用 Model 并映射响应，共用的请求适配和资料补全 Cookie 放在 `src/http/`。数据库实体放在 `src/entities/`，依赖资源由 `src/services/` 和应用入口装配。`@9z/user-center-shared` 维护用户中心的服务标识和公共路由，`src/protocol/account-rules.ts` 维护表单和 Model 共用的账号字段规则。
- 登录、注册、补全资料和找回密码页面复用 `@9z/ui-shared` 的表单、操作和反馈组件。`src/views/tailwind.css` 声明主题和类名扫描范围，由 `scripts/build-view.ts` 编译并交给现有 RSC 发布流程。
- 资料补全凭证只允许对未填写昵称的账号提交一次资料。Controller 通过 `src/clients/authorization-client.ts` 调用 Registry 中的 `auth-center`，按 `@9z/auth-center-shared` 的契约提交已验证的登录身份并续接原请求。授权中心独立管理 Web 会话和续接状态。
- 登录页的 View Controller 使用请求 Cookie 检查已有会话，已登录的浏览器直接进入授权中心的续接页。续接路径由授权中心的公开契约生成。
- 登录确认密码记录时在数据库共享锁内读取授权中心的凭据标记。密码重置 Model 持有写锁并在提交密码前撤销旧会话，撤销失败则回滚并释放验证码占用。
- 通过公开 Gateway 页面测试注册、登录、补全资料和密码重置。改动 Redis 操作时验证单节点和集群。
