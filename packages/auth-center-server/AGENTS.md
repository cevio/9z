# Auth Center Server

> [!IMPORTANT]
> **严格遵守根指引的文件职责与目录归属规则。** 本包 `src/` 根目录只保留 `app.ts`、`ainess.config.ts` 和 `cli.ts`，分别负责应用装配、读取 Registry 启动配置和提供启动命令。

- 本包独立启动并以 `auth-center` 注册到 Ainess Registry。应用装配连接配置中心、Redis 和 Micro，并挂载授权协调服务。
- `@9z/auth-center-shared` 提供 Ainess Micro 契约，`@9z/auth-center-shared/scene` 和 `@9z/auth-center-shared/failure` 提供可由浏览器复用的场景和错误定义。`src/protocol/` 映射授权失败。
- `src/controllers/authorization/web.rpc.ts` 负责 `authorization.web` 的边界校验、请求映射和错误转换。`src/models/web-authorization.model.ts` 提供 Web 授权操作。
- `src/controllers/logout.rpc.ts` 接收 Gateway 按文件路由转发的退出请求。`src/http/logout.ts` 校验来源和查询参数后调用授权 Model。
- `src/controllers/start.rsc.ts` 接收 `/auth-center/start` 的场景及参数，按登录状态重定向。`src/controllers/continue.rsc.ts` 为 `/auth-center/continue` 返回重定向或 RSC 流。`src/services/continuation-view.service.ts` 加载渲染器，`src/views/` 维护继续页和产物标识。
- `src/app.ts` 装配授权场景及登录入口。`src/http/authorization-start.ts` 按装配结果提供场景入口，并将 Web Model 的结果转换成页面响应。默认登录路径和提交范围来自 `@9z/user-center-shared`。
- 页面通过 `@9z/gateway-shared` 声明 `view.start` 和 `view.continue`，退出登录通过 HOM Controller 声明 `logout`，按请求中显式携带的入口种类处理。
- `src/services/auth-center.service.ts` 协调授权。`src/adapters/` 定义统一授权出口、Web 参数校验及响应转换。`src/stores/web-store.ts` 管理 Redis 续接状态、会话、过期和撤销。
- 适配器基类的 `logout()` 统一编排退出。场景通过 `logoutInput()` 提供撤销命令，通过注入的撤销操作处理会话，并通过 `logoutReturn()` 映射结果。基类应用统一的响应默认值。
- 用户中心完成账号验证并通过内部 RPC 提交可信身份。用户 ID 和认证时间由用户中心服务端生成。会话凭证通过 Cookie 交付。资料补全沿用原浏览器和原认证身份。
- `readEpoch` 和 `revoke` 管理 Web 认证证明的 Redis 凭据标记。会话与续接使用标记区分密码重置前后的认证。`identity` 通过 Web 适配器的 `check()` 读取已验证身份，缺少有效会话时返回 `null`。
- Registry 登记、Micro 调用、停机注销和浏览器入口由[用户中心的 Gateway 集成测试](../user-center-server/AGENTS.md)覆盖，需设置 `USER_CENTER_PG_TEST_URL`。
- 涉及 Redis 的改动分别验证单节点和实际集群。本包存储测试默认启动本机 `redis-server`。集群测试按 [README.md](README.md#验证) 设置 `AUTH_CENTER_TEST_REDIS_NODES`，值为逗号分隔的本机端口列表。
