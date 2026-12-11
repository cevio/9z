# gateway-shared 开发指引

本包负责 HOM、页面流和首页导航的共享契约，以及能力提供方具名 Controller 的声明和公开清单装配。使用方式见 [README.md](README.md)。

- 请求、HOM 响应和导航编解码在 `src/protocol.ts`。页面声明、装配和流式响应编解码在 `src/page.ts`。
- 公开 API 在 `*.rpc.ts` 中用 `definePublicHOMController()` 声明。页面在 `*.rsc.ts` 或 `*.rsc.tsx` 中用 `definePageController()` 声明并装配为具名 `view.*` 流式方法。`publicHOMControllers()` 装配两种 Controller，并从显式声明生成 `hom.list`。Gateway 调用命名方法前先查询清单，并按 HTTP 入口选择页面或 API。`./paths` 是浏览器安全的路由辅助入口。
- 文件发现和方法命名使用 Ainess Loader。Controller 收到服务名之后的原始路径、完整请求目标和原始编码参数。
- 需要二次分流页面的服务通过 `scopePage` 显式挂载作用域。调用方优先匹配具名页面，作用域 Controller 完成授权后使用 `forwardScopedPage()` 转发。页面调用协议使用 `@9z/page-routing-shared` 处理作用域路径并校验分流链，HTTP 宿主校验最终构建目标的归属。
- Controller 通过 Cordis Context 调用所属服务的 Model。RPC 方法管理字节与协议转换，目录及监听生命周期由宿主装配。
- 首页导航辅助函数只调用 `gateway` 的公开协议。发布权限、版本和存储归目录服务管理。
- 根目录完整验证用 `pnpm test`。本包测试使用实际 Ainess TCP RPC 验证方法与路径分发。
