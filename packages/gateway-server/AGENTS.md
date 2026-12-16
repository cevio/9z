# Gateway Server

- 本包拥有网站的公开 HTTP 入口。它解析 View、HOM 和上传，按原始命名空间与路径计算 RPC 方法，依据目标服务发布的 HOM Controller 清单决定是否转发，再将 Micro 的结果映射到 HTTP。请求协议、公开清单由 `@9z/gateway-shared` 维护。
- 路由 Controller 调用 `src/http/` 的 HTTP 和 RPC 适配层。适配层负责转发、编解码、传输错误映射和上传文件的本机暂存、按需流式转发及回收。首页通过 `@9z/home-shared` 调用 Home 的 `navigation.home.resolve`，由 Home 管理首页导航、RSC 发布目录、布局和缓存。
- View 由目标服务的 `view.*` 方法返回完整页面或错误页的状态和 Flight 流。Gateway 校验页面构建归属，通过 Ainess RSC Host 的 `resolveBuild` 调用 `@9z/rsc-shared/resolver`，按模块和构建标识从本机缓存或 Registry 中的对应服务加载产物，再输出首屏 HTML、导航响应和资源。`src/ainess.config.ts` 装配通用 Gateway，应遵循根指引的 Gateway 页面归属规则。RSC Host、本地首页发布清单位置、通用浏览器入口和本地首页布局放在 `src/views/`。
- 首页导航使用 `@9z/ui-shared` 的链接组件。`src/views/tailwind.css` 由 `scripts/build-browser.ts` 编译为首页样式。`src/views/home-client.ts` 引入该样式，随首页 RSC 构建发布，由 RSC Host 管理切页时的加载和卸载。
- Gateway 的 `build` 和 `prepack` 只处理本包的首页 RSC 产物。其他页面服务独立发布其产物。
- `src/controllers/` 放 HTTP、页面和 Micro 路由定义。首页使用 `index.rsc.ts`，由本地 HTTP Controller 调用。HTTP 适配和 HOM、上传共用的请求处理放在 `src/http/`。Gateway 根据根规则从原始服务名、路径和入口得出精确的 RPC 方法。
- 生产入口通过 `ainess start` 启动。配置和验收步骤见 [README.md](README.md)。修改装配、路由和上传后从公开入口验证。
- 工作区的 `@9z/gateway-server/testing` 供 Blog 和 User Center 集成测试启动和释放独立 Gateway。测试夹具只在 `test/gateway.ts` 维护，`pnpm pack` 仅公开运行时入口，`test/pack.test.ts` 核实发布清单。
- Home 和 Admin 联调测试依赖本机 `redis-server` 和隔离 PostgreSQL 的 `HOME_PG_TEST_URL`。浏览器用例还需要 Google Chrome。
- 修改 RSC 加载或归属校验时，验证同一 Gateway 进程能接入新服务和新构建。直接请求不存在的构建资源应返回 404，缺少版本资源时由用户手动刷新。检查缓存中的 SSR 模块使用 Gateway 的 React 实例。业务页面返回的 Flight 引用了缺失的构建、未登记的入口或不属于最终提供方的模块时，Gateway 关闭该流并返回 502。
- 修改浏览器入口或 RSC 导航时，用真实浏览器验证普通站内页面链接、后退和前进均收到 Flight 响应，沿用原文档。未登录访问受限页面时，确认浏览器仍能跳转到授权入口并保留 `returnTo`。

- 在 HTTP 装配中由 `@9z/mcp-shared` 接管 MCP、OAuth 及发现路径。`gateway.mcp.origin` 未配置时不启用。保留原始凭证选择，拒绝重复或被 Connection 声明为逐跳的 Authorization，不允许降级到 Cookie。
