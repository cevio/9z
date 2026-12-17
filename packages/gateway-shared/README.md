# @9z/gateway-shared

共享 HOM 和页面流协议。Zod Schema 支持 Ainess Model 使用的 Standard Schema。Gateway 根据 HTTP 路由直接调用服务声明的具名方法。`joinCookieHeaders` 按原顺序合并 Cookie 请求头，`readCookie` 返回首个同名值。Cookie 的命名和凭证校验由各业务服务负责。

`readRpcReplicas(addresses, deadline, read)` 并行读取一组内部 RPC 副本。调用方提供本次读取的截止信号，在 `read(peer, signal)` 中用传入的信号请求和校验数据。结果按地址顺序返回。任一读取失败时取消其余读取，保留原错误，逐个关闭连接，不重试。

## 具名 Controller

服务在 `controllers/` 中通过 `definePublicHOMController()` 声明 `*.rpc.ts` API，通过 `definePageController()` 声明 `*.rsc.ts` 或 `*.rsc.tsx` 页面。两者使用 `publicHOMControllers({ directory, inject })` 装配，由原生 `microListener` 监听。Gateway 通过内部 `hom.list` 查询显式声明的公开方法。普通 RPC 继续供服务间调用。

HOM 默认沿用 `RpcMode.Unary`。可能返回长 JSON 的公开 API 在 `definePublicHOMController` 中指定 `mode: RpcMode.ServerStream`，处理函数仍返回 `encodeHomResponse` 的结果。`publicHOMControllers` 在内部 `hom.list` 中保留页面和普通 API 的名称字符串，用 `{ name, mode: RpcMode.ServerStream }` 标明分帧 API。`listPublicHOMMethods` 返回值仍为方法名数组。`findPublicHOMRpc` 根据清单选择 `request` 或 `stream`，单次请求只执行一次，取消信号沿用调用方传入的 `signal`。只有收齐字节并解码后才发送 HTTP 响应。升级时先更新读取清单的 Gateway 和页面转发方，再上线分帧 API。

浏览器安全入口 `@9z/gateway-shared/paths` 导出 `gatewayNamespacePattern`，供页面字段和服务端 `namespaceSchema` 共用服务名规则。
`splitRequestTarget(target)` 按首个问号拆分原始路径与查询参数，返回 `{ path, params }`。Gateway 和页面使用同一规则，保留查询值内的问号及重复参数。

Gateway 用 `encodeViewRequest()` 和 `encodeHomRequest()` 写入 `kind: 'view'` 和 `kind: 'hom'`。Controller 从 `call.data` 取得已校验的请求及原始请求地址 `requestTarget`。浏览器和服务通过 `@9z/gateway-shared/paths` 生成页面地址 `/{namespace}/{...paths}` 和 API 地址 `/-/{namespace}/{...paths}`。

`path` 是 namespace 分隔符之后的原始字符串，保留重复斜杠及转义。完整的 `requestTarget` 保留查询串，`rawQuery` 与 `headers` 以数组保留重复值。上传请求使用 `upload`，普通 JSON 请求可以携带 `body`。

大 JSON 双向分帧通过 `{ mode: RpcMode.Bidi, maxJsonBytes }` 显式公开。Gateway 按声明限制请求体，首帧仅发 HOM 元信息，后续输入帧发送 JSON 原始字节。接收端复核总长度、合并解码并调用处理函数，返回的编码 HOM 响应同样分帧。普通方法的请求上限不变。

附件使用 `{ mode: RpcMode.ServerStream, binary: true }`。另声明 `pathParam: true` 时要求一个尾部路径段，具名方法优先匹配。处理函数返回 `{ type, filename, fallback, bytes }` 或已编码的 HOM 错误。成功首帧发送 200、媒体类型、文件名和 1 至 33,554,432 字节的长度，后续为原始字节。Gateway 校验元信息后按流转发，中途长度不符时终止。首帧及后续空闲超时分别为 30 秒。取消信号沿用调用方的 `signal`。

同一入口可显式返回流式 `HomDownload`。除 `type, filename, fallback` 外，传入 `streamed: true`、`inline`、`status`、正整数 `length` 和惰性 `bytes: AsyncIterable<Uint8Array>`。可选 `etag` 和 `acceptRanges`。200 表示完整流，206 必须提供 `range: { start, total }`，其中 `start + length` 不得超过总长度。此模式不受内存附件 32 MiB 上限限制。原有附件契约保持不变。

服务负责鉴权、处理请求方法与字节范围、核对实际文件和释放数据源。HEAD 只需要首帧，勿提前打开文件。范围无效时可返回编码的 HOM 错误和相应响应头。Gateway 根据元信息设置状态、长度、内联或下载、范围和缓存头。调用方取消或传输长度错误时停止流，不重放已发送字节。

有文件的 API 声明 `RpcMode.ClientStream`，`hom.list` 以 `{ name, mode: RpcMode.ClientStream }` 公布。Gateway 只在 `upload.fields` 和 `upload.files` 发送表单与文件信息。每个文件包含 `fieldName`、`originalName`、可选 `mediaType` 和 `sizeBytes`。`call.input` 按文件顺序发送字节，不传服务器路径。先校验字段、文件数量和业务上限，再按各自 `sizeBytes` 读取。需要一次接收整个有界内容时可用 `readUpload(input, size)`，长短不符会拒绝。取消由信号传递，响应仍为单帧。Gateway 在调用结束后移除本机暂存。

需要限制浏览器来源的 Controller 可调用 `allowsSameOriginRequest(request.headers)`。无 `Origin` 和 `Sec-Fetch-Site` 时允许调用。有来源信息时，要求唯一的 `Sec-Fetch-Site: same-origin`，如带有 `Origin`，它也必须唯一且为规范的来源地址。

## 页面流

页面方法在文件路径对应的方法名之前加上 `view.`。同路径的 HOM API 使用原方法名。`openPublicPage()` 校验公开清单并打开页面流。首帧为 JSON 元数据。带 RSC 构建目标的响应可以使用 200 或 4xx、5xx 状态，可携带标题，后续帧为 Flight 字节。仅状态的 400、403、404、413 响应以及跳转响应只发送首帧。跳转携带 `location`，可附带 `set-cookie` 数组和 `cache-control: ['no-store']`。

页面可通过 `authorizePage` 配置服务级权限检查，在渲染前执行。所属服务可用 `renderPageError` 将拒绝结果或首帧发送前的页面异常渲染成自己的错误页。页面 Controller 或错误页渲染器返回构建目标与 `openStream()`，由装配层在 GET 请求中开启渲染。HEAD 返回页面元数据。Gateway 校验站内跳转及 RSC 产物归属，保留页面响应的状态。页面流沿用请求的取消信号，消费者提前结束时关闭返回的流。

需要承接下游页面的服务在 `publicHOMControllers()` 中传入由 `definePageController()` 声明的 `scopePage`。作用域方法以保留名 `view.$scope` 发布，并使用同一套鉴权和错误处理。按 `{ namespace, path }` 调用 `openPublicPage()` 时，先匹配公开的具名页面，再对形如 `{namespace}/{...paths}` 的剩余路径尝试已发布的作用域方法。

作用域 Controller 使用 `splitScopedPagePath()` 拆出下一层，完成自己的授权后，通过 `forwardScopedPage()` 调用下游页面。辅助函数保留完整请求地址、查询、请求头和取消信号，重写服务名和剩余路径。响应的 `providers` 按分流顺序记录服务名，每一项须与请求路径的相应前导段一致，最后一项供 Gateway 校验 Flight 构建目标的归属。

首页导航、RSC 区块发布与编排通过 [@9z/home-shared](../home-shared/README.md) 调用 Home 服务。`gatewayService` 保留给 Gateway 的注册名和本地首页构建标识。

从仓库根目录运行以下验证。

```sh
pnpm --filter @9z/gateway-shared build
pnpm --filter @9z/gateway-shared typecheck
pnpm --filter @9z/gateway-shared test
```

## 插件内部方法

插件或目录服务调用 `provideInternalMethods(api, methods)`，将 `readonly RpcMethod[]` 绑定到当前实例的 API 对象或函数。该函数返回原 API，供 `ctx.provide` 或 `defineService.setup` 直接使用。应用在 `publicHOMControllers` 的 `inject` 中声明提供方。装配器加载文件后，只收集所声明服务上的方法，校验重名及保留名称，交给同一个 Micro 监听器。冲突阻止启动。内部方法不进入 `hom.list`。Cordis 按依赖关系卸载，重新装配时从新实例收集方法。
