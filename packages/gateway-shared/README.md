# @9z/gateway-shared

共享 HOM、页面流和首页导航协议。Zod Schema 支持 Ainess Model 使用的 Standard Schema。Gateway 根据 HTTP 路由直接调用服务声明的具名方法。

## 具名 Controller

服务在 `controllers/` 中通过 `definePublicHOMController()` 声明 `*.rpc.ts` API，通过 `definePageController()` 声明 `*.rsc.ts` 或 `*.rsc.tsx` 页面。两者使用 `publicHOMControllers({ directory, inject })` 装配，由原生 `microListener` 监听。Gateway 通过内部 `hom.list` 查询显式声明的公开方法。普通 RPC 继续供服务间调用。

Gateway 用 `encodeViewRequest()` 和 `encodeHomRequest()` 写入 `kind: 'view'` 和 `kind: 'hom'`。Controller 从 `call.data` 取得已校验的请求及原始请求地址 `requestTarget`。浏览器和服务通过 `@9z/gateway-shared/paths` 生成页面地址 `/{namespace}/{...paths}` 和 API 地址 `/-/{namespace}/{...paths}`。

`path` 是 namespace 分隔符之后的原始字符串，保留重复斜杠及转义。完整的 `requestTarget` 保留查询串，`rawQuery` 与 `headers` 以数组保留重复值。上传请求使用带文件引用的 `upload`，普通 JSON 请求可以携带 `body`。

## 页面流

页面方法在文件路径对应的方法名之前加上 `view.`。同路径的 HOM API 使用原方法名。`openPublicPage()` 校验公开清单并打开页面流。首帧为 JSON 元数据，200 携带 RSC 构建目标和可选标题，后续帧为 Flight 字节。400、403、404 和跳转响应只有首帧。跳转携带 `location`，可附带 `set-cookie` 数组和 `cache-control: ['no-store']`。

页面可通过 `authorizePage` 配置服务级权限检查，在渲染前执行。成功的页面 Controller 返回构建目标与 `openStream()`，由装配层在 GET 请求中打开渲染流。HEAD 返回页面元数据。Gateway 校验站内跳转及 RSC 产物归属。页面流沿用请求的取消信号，消费者提前结束时关闭返回的流。

## 首页导航

`registerFrontNavigation(micro, snapshot, options?)` 通过 `navigation.home.publish` 向 `gateway` 发布完整首页导航快照。快照包含 `namespace`、递增 `revision` 与 `entries`，空数组表示撤回。`listFrontNavigation(micro, options?)` 通过 `navigation.home.list` 读取并校验协议。源服务在导航条目中声明相对于自身 namespace 的路径或一项 RSC 目标。

从仓库根目录运行以下验证。

```sh
pnpm --filter @9z/gateway-shared build
pnpm --filter @9z/gateway-shared typecheck
pnpm --filter @9z/gateway-shared test
```
