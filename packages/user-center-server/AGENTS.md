# User Center Server

> [!IMPORTANT]
> **严格遵守根指引的文件职责与目录归属规则。** 本包 `src/` 根目录只放 `app.ts`、`ainess.config.ts` 和 `cli.ts`，分别负责应用装配、读取 Registry 启动配置和提供启动命令。

- 本包拥有邮箱密码登录、通行密钥登录和管理、注册、个人资料编辑、邮箱找回密码及账号禁用状态。`src/controllers/*.rsc.ts` 入口装配为 `view.*`，在用户中心直接渲染 RSC 流。表单提交由对应的 HOM Controller 承载。
- `src/controllers/users/list.rsc.ts` 提供超级管理员用户列表。Admin 鉴权后将 `/control/user-center/users/list` 转发到 `view.users.list`。Controller 校验后台入口地址并通过授权中心验证会话，Model 校验 PostgreSQL 中当前的超级管理员权限，按页读取最小展示字段。User Center 构建该页面自己的 Flight 入口，并通过 Admin 的公开构建入口复用后台外壳。
- `src/services/admin-navigation.ts` 在 Micro 入口启动后向 Admin 发布直达用户列表的一级「用户」链接。启动时暂不可达的 Admin 由后台任务重试，停机时取消在途调用。
- Model 校验字段并管理 PostgreSQL 用户记录。验证码和频率限制使用 Redis。SMTP 服务维护邮件配置、传输和发码文案。
- React 界面、样式和样式类型声明放在 `src/views/`。Controller 解释请求、调用 Model 并映射响应，共用的请求适配 放在 `src/http/`。数据库实体放在 `src/entities/`，依赖资源由 `src/services/` 和应用入口装配。`@9z/user-center-shared` 维护用户中心的服务标识和公共路由，`src/protocol/account-rules.ts` 维护表单和 Model 共用的账号字段规则。
- 登录、注册、编辑个人资料和找回密码页面复用 `@9z/ui-shared` 的表单、操作和反馈组件。`src/views/tailwind.css` 声明主题和类名扫描范围，由 `scripts/build-view.ts` 编译并交给现有 RSC 发布流程。
- 注册时昵称必填，与编辑资料共用昵称校验。Controller 通过 `src/clients/authorization-client.ts` 调用 Registry 中的 `auth-center`，按 `@9z/auth-center-shared` 的契约提交已验证的登录身份并续接原请求。授权中心独立管理 Web 会话和续接状态。
- `/user-center/profile` 是独立的已登录用户页面，复用首页的站点导航和账号菜单。编辑目标来自授权中心验证的当前会话。提交中的 `expectedUserId` 只用于检测页面打开后切换账号的情况，目标仍由当前会话决定。
- 登录页的 View Controller 使用请求 Cookie 检查已有会话，已登录的浏览器直接进入授权中心的续接页。续接路径由授权中心的公开契约生成。
- `controllers/users/profile.rpc.ts` 承载内部 Micro 方法 `users.profile`，契约与调用函数来自 `@9z/user-center-shared/users`。Model 从 `services/user-profile-cache.service.ts` 读取用户资料。缓存按数据源和用户 ID 隔离，未命中时由缓存加载器查询 PostgreSQL，保存已缓存的字段后刷新对应条目及其过期时间。`controllers/users/access-level.rpc.ts` 承载内部方法 `users.access-level`，由 Model 读取 PostgreSQL 的当前账号等级。
- `controllers/users/account.rpc.ts` 承载内部 Micro 方法 `users.account`。Controller 通过授权中心核实调用方转交的浏览器会话，Model 只读取当前会话本人的邮箱、昵称和头像，供后台外壳使用。
- 登录和个人信息的页面 Controller 决定通行密钥入口是否可见。已登录的个人信息页直接调用 `userPasskeys.list`，通过 RSC 返回密钥摘要，首屏 HTML 包含列表或空状态。`controllers/passkeys/` 负责通行密钥操作请求编排。`http/passkey-route.ts` 从 `passkey.origins` 匹配当前主机并校验提交来源和会话。`userPasskeys` Model 按 `passkey.rpId` 统一注册、验证和管理密钥，挑战和再次验证记录按来源隔离。登录复用授权中心的 `inspect` 和 `apply`。密码重置保留密钥。通过隔离库和 Chrome 虚拟验证器验证新增、重命名、移除、再次验证、双域登录和同步退出。
- 登录确认密码记录时在数据库共享锁内读取授权中心的凭据标记。密码重置 Model 持有写锁并在提交密码前撤销旧会话，撤销失败则回滚并释放验证码占用。
- `accountManagement` 统一处理账号管理请求的来源和会话，向 Controller 传入已验证的操作者 ID。`controllers/users/forbidden.rpc.ts` 承载后台账号禁用和恢复操作。User Center Model 校验操作者当前的超级管理员权限并禁止超级管理员禁用自己。禁用时持有目标账号写锁并通过授权中心撤销会话。登录在验密后检查当前禁用状态，由 `login-forbidden.rsc.ts` 渲染 HTTP 403 错误页。
- `test/application.test.ts` 通过 `USER_CENTER_PG_TEST_URL` 连接隔离的 PostgreSQL 测试库，未设置时整组跳过。组内的浏览器导航用例还需要 Google Chrome。
- 通过公开 Gateway 页面测试注册、登录、编辑个人资料和密码重置。通过独立 Micro 客户端验证完整资料的缓存命中、保存时刷新和数据源切换。
- 后台功能变更通过 Gateway 验证受影响的行为。超级管理员权限变化后，再次访问用户列表按最新权限判定。超级管理员不能禁用自己。禁用账号后旧会话失效，恢复后可重新登录，旧会话仍无效。
- 改动 Redis 操作时分别验证单节点和实际集群。集成测试默认启动本机 `redis-server`。集群测试按 [README.md](README.md#构建和验证) 设置 `USER_CENTER_TEST_REDIS_NODES`，值为启动节点 JSON 数组。

- `controllers/users/level.rpc.ts` 经 Web 会话只允许超级管理员调整其他非超管账号的 0、1 等级。2 只通过数据库设置。更改等级不撤销各服务授权或 MCP 绑定。
- 在用户列表维护权限绑定。`users/scopes` 接受超级管理员 Web 会话的 GET 和 PATCH，PATCH 只返回事务提交的 `{ version, scopes }`，页面另行 GET 刷新目录。目录查询在账号锁外执行，写入时复核超级管理员和版本。`users.permissions`、`users.consent` 与 `scopes.publish` 仅供内部调用。账号绑定由 PostgreSQL 管理，Registry 反向读取服务目录，Redis 保留最高修订。服务离线暂停有效权限，不能删除绑定。
