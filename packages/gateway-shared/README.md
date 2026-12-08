# @9z/gateway-shared

共享 HOM、View 和首页导航协议。Zod Schema 支持 Ainess Model 使用的 Standard Schema。HOM 在能力提供方用 Ainess Loader 加载 Controller，再注册到该服务的 Micro 监听器。

## HOM Controller

服务注册了 `posts.find` Model 操作后，可用以下 `posts/[id].hom.ts` 声明入口。生产装配扫描 TypeScript 编译生成的 `.hom.js`，源码运行时可显式传入 `extensions: ['.ts']`。

```ts
import { RpcMode } from '@ainess/rpc'
import { defineHOMController } from '@9z/gateway-shared'

export default defineHOMController(ctx => ({
  mode: RpcMode.Unary,
  method: 'GET',
  async handle({ data, signal }) {
    const result = await ctx.models.posts.find({ id: data.params.id }, { caller: null, signal })
    return { status: 200, body: result }
  },
}))
```

能力提供方用 `loadHOMControllers(ctx, { directory, signal })` 装配目录。返回的路由交给 `createHOMRpcMethod(routes)`，得到普通 Ainess 一元 RPC 方法 `hom.request`。声明文件通过其 Context 获取已注入的 Model，该 Model 负责域数据和权限。

静态段优先于参数段与通配段。HTTP 方法精确匹配，同方法等价路由在装配时报告冲突。路径未知返回 404，路径已知但方法不匹配返回 405 与 `Allow`。

`path` 是 namespace 分隔符之后的原始字符串，保留重复斜杠及转义。HOM 参数同样保留其实际编码。完整的 `requestTarget` 保留查询串，`rawQuery` 与 `headers` 以数组保留重复值。上传请求使用带文件引用的 `upload`，普通 JSON 请求可以携带 `body`。

## View 与首页导航

用 `encodeViewRequest()` 和 `decodeViewResolution()` 调用 `view.resolve` 或 `admin.view.resolve`。200 返回构建目标和页面 slot，404 或重定向由协议状态表达。委托的 slot 可以通过 `service` 标明其 Registry 服务归属，宿主校验该归属和已挂载构建。

`registerFrontNavigation(micro, snapshot, options?)` 通过 `~.navigation.home.publish` 向 `gateway` 发布完整首页导航快照。快照包含 `namespace`、递增 `revision` 与 `entries`，空数组表示撤回。`listFrontNavigation(micro, options?)` 通过 `~.navigation.home.list` 读取并校验协议。源服务在导航条目中声明相对于自身 namespace 的路径或一项 RSC 目标。

从仓库根目录运行以下验证。

```sh
pnpm --filter @9z/gateway-shared build
pnpm --filter @9z/gateway-shared typecheck
pnpm --filter @9z/gateway-shared test
```
