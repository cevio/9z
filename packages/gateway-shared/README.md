# @9z/gateway-shared

共享 HOM、View 和首页导航协议。Zod Schema 支持 Ainess Model 使用的 Standard Schema。Gateway 根据 HTTP 路由直接调用服务注册的 RPC 文件。服务端文件用这里的编解码处理请求和响应。

## 具名 HOM Controller

公开 HTTP 入口使用实际的 `*.rpc.ts` 文件。服务以 `definePublicHOMController()` 声明这些入口，以 `publicHOMControllers({ directory, inject })` 装配目录，并使用原生 `microListener`。公开方法清单从已加载的 Controller 生成，`listPublicHOMMethods(micro, namespace, options)` 在 Gateway 直接调用实际方法名之前读取该清单。普通 RPC 继续供服务间调用。

Gateway 分别用 `encodeViewRequest()` 和 `encodeHomRequest()` 写入 `kind: 'view'` 或 `kind: 'hom'`。`definePublicHOMController()` 统一校验和解码请求，Controller 从 `call.data` 取得带 `kind` 的请求。如果入口只接受一种请求，在声明时传入 `view` 或 `hom`。`requestTarget` 保留浏览器实际请求的地址。浏览器和服务可通过 `@9z/gateway-shared/paths` 生成同一套入口地址。

`path` 是 namespace 分隔符之后的原始字符串，保留重复斜杠及转义。完整的 `requestTarget` 保留查询串，`rawQuery` 与 `headers` 以数组保留重复值。上传请求使用带文件引用的 `upload`，普通 JSON 请求可以携带 `body`。

## View 与首页导航

调用具体页面的 RPC 时使用 `encodeViewRequest()` 和 `decodeViewResolution()`。200 返回构建目标和页面 slot，400 表示请求无效，404 表示页面不存在。重定向提供 `location`，可附带 `set-cookie` 数组和 `cache-control: ['no-store']`。Gateway 校验目标是站内路径后再发送重定向和响应头。Gateway 按被调用的服务名核对所有 slot 的 RSC 产物归属。

`registerFrontNavigation(micro, snapshot, options?)` 通过 `~.navigation.home.publish` 向 `gateway` 发布完整首页导航快照。快照包含 `namespace`、递增 `revision` 与 `entries`，空数组表示撤回。`listFrontNavigation(micro, options?)` 通过 `~.navigation.home.list` 读取并校验协议。源服务在导航条目中声明相对于自身 namespace 的路径或一项 RSC 目标。

从仓库根目录运行以下验证。

```sh
pnpm --filter @9z/gateway-shared build
pnpm --filter @9z/gateway-shared typecheck
pnpm --filter @9z/gateway-shared test
```
