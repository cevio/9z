# @9z/gateway-server

网站统一 HTTP 入口。它挂载首页、转发请求，并使用 Ainess RSC Host 将其他微服务的 Flight 流输出为首屏 HTML 或导航响应。

| HTTP | 接收方 |
| --- | --- |
| `/-/{namespace}/{...paths}` | 接收 JSON 或 multipart，由同一个命名 RPC 处理，上传请求携带暂存文件引用 |
| `GET`、`HEAD` `/{namespace}/{...paths}` | 调用目标服务的 `view.*` 页面方法，读取响应状态和 Flight 流 |
| `GET`、`HEAD` `/` | 从 Home 读取有序页面数据，装配本地内容与已选的服务区块 |

`namespace` 原样匹配 Registry 服务名。Gateway 将静态路径段用 `.` 拼接。页面入口优先调用 `view.<路径>`，API 入口调用 `<路径>`。例如 `/user-center/login` 调用 `view.login`，`/-/user-center/login` 调用 `login`。已公开作用域的服务可以接收未匹配的嵌套页面，继续处理剩余路径。Gateway 按公开清单选择方法，无可用入口时返回 404。`/-/rsc` 提供 RSC 运行资源。

Gateway 根据入口选择 View 或 HOM 编码，RPC 请求用 `kind: 'view'` 和 `kind: 'hom'` 区分两种协议。请求仍携带完整请求目标、HTTP 方法和查询参数。网关的发送、接收和响应转换由 `src/http/` 负责。

页面所属服务在 `view.*` 中执行访问校验，将生成的 Flight 流和确切的 `moduleId`、`buildId`、`entryId` 一起返回。Gateway 按最终响应的服务检查归属，从共享目录按需加载同一版本。Ainess RSC Host 据此输出首屏 HTML 或站内导航响应，并在浏览器直接请求指定版本的资源时按需加载。程序化宿主可通过 `createGatewayApp()` 的 `views` 选项装配宿主布局与对应的浏览器入口。

页面服务可在原命名方法上返回错误状态和错误页 Flight 流。Gateway 用原始状态输出 HTML，并保留 Flight 请求的错误状态。页面方法未发布或服务无法连接时，Gateway 直接返回路由或传输状态。

首访和刷新时浏览器加载 HTML。水合完成后，默认浏览器入口通过 `root.navigate()` 加载普通站内页面链接，成功后写入浏览器历史。前进和后退按当前地址请求 Flight，不新增历史记录。连续切换时取消上一次尚未完成的请求。需要 HTTP 重定向或显示错误页时，由浏览器直接打开目标地址。

带 `target` 的链接（包括 `target="_self"`）、下载、外链、带片段的链接和修饰键点击保留浏览器行为。业务代码通过 `location.assign()`、`location.replace()` 发起的跳转不经过链接处理。

页面沿用 Ainess 的 `HEAD` 回退，复用 `GET` 路由并只返回响应头。Gateway 继续传递原始 HTTP 方法，由目标 RPC 决定具体处理行为。

HTTP、页面与 Micro Controller 共用 `src/controllers/`。HTTP Controller 从原始请求目标读取服务名和路径。本站首页的页面入口是 `index.rsc.ts`，由本地 HTTP Controller 装配。

## 配置与启动

### `gateway.config.yaml`

将文件放在 Ainess 配置中心的配置目录，默认是 `~/.registry/configs/`。最小配置包含 HTTP 端口、上传暂存目录和 RSC 共享产物目录。

```yaml
http:
  port: 3000
  uploadDirectory: /absolute/path/to/shared/uploads
rsc:
  artifactDirectory: /absolute/path/to/shared/rsc-artifacts
```

完整结构如下。`port`、`uploadDirectory` 和 `artifactDirectory` 必填，其余字段均可省略，下例给出了默认值。

```yaml
http:
  port: 3000                             # HTTP 端口。使用 0 时由系统分配
  uploadDirectory: /absolute/path/to/shared/uploads
  shutdownTimeoutMs: 30000               # HTTP 停机时等待请求排空的时限，毫秒
  maxJsonBytes: 65524                    # JSON 请求体上限，字节
  maxUploadBytes: 33554432               # 整个 multipart 请求体上限，32 MiB
  maxUploadFileBytes: 16777216           # 单个上传文件上限，16 MiB
  maxUploadFiles: 8                      # 每次上传的文件数上限
  maxUploadFields: 32                    # 每次上传的文本字段数上限
  maxUploadFieldBytes: 8192              # 单个文本字段上限，8 KiB
  uploadReceiveTimeoutMs: 300000         # 接收上传的时限，5 分钟
  uploadTtlMs: 900000                    # 暂存文件的保留时长，15 分钟
rsc:
  artifactDirectory: /absolute/path/to/shared/rsc-artifacts
```

监听器读取 `http.port` 和 `http.shutdownTimeoutMs`。上传暂存目录必须是绝对路径。`maxJsonBytes` 的默认值为 65,524 字节。序列化后的 HOM 和 View 请求超出目标 RPC 方法的载荷上限时，Gateway 返回 413。

### 启动

先启动 Ainess Registry 和配置中心。Gateway 直接读取 `gateway.config.yaml`。首页依赖 [Home 服务](../home-server/README.md)，Home 使用 PostgreSQL 和 Redis。两个服务可分别启动，Home 尚未注册时首页返回 503，其他服务仍可独立访问。

```sh
pnpm build
pnpm --filter @9z/gateway-server start
```

`start` script 和 `gateway-server` bin 共用一个 Commander 入口，由 `ainess start` 加载 `~/.registry/.env`。从仓库根目录执行 `pnpm --filter @9z/gateway-server start --env-file ./local.env` 可以指定根目录下的环境文件。bin 安装到 `PATH` 后可直接执行 `gateway-server --env-file ./local.env`。

用 `REGISTRY_HOST` 和 `REGISTRY_PORT` 引导 Registry 连接。本机默认 `127.0.0.1:9900`。HTTP 监听 `127.0.0.1`，端口从配置中心取得。Micro 监听地址优先读取 `MICRO_HOST`，省略时由 Ainess 自动选择 IP，端口由系统分配。上传目录、上传限额和 RSC 共享目录的配置在启动时读取。

上传回传的 `fileKey` 相对于共享暂存目录。处理方的副本需要能读取 Gateway 写入的文件。同机默认以同一个系统用户运行。

### RSC 发布

Gateway 的常规 `build` 先删除本包的 `dist/`，再生成代码、浏览器资源和本地首页 RSC 产物。构建完成后运行 `pnpm --filter @9z/gateway-server pack`，`prepack` 只收录 `dist/home-publication.json` 指定的首页构建。

Gateway 用 esbuild 压缩 `/-/rsc/client/` 下的浏览器脚本。`runtime.js` 集中打包 React、React DOM 和 React DOM Client，宿主入口 `entry.js` 和页面通过 import map 加载的 React 模块复用同一份实例。两个 JSX 运行时按需独立加载。

页面构建资源位于 `/-/rsc/assets/<moduleId>/<buildId>/`。首屏和站内导航加载的脚本统一使用 `.js` ESM。服务端和私有 SSR 入口保留 `.mjs`，不向浏览器公开。

业务服务先构建，在其新实例接收流量前，把同一次构建的产物发布到 Gateway 配置的绝对路径。已有依赖产物时，只需运行目标服务的 `build`。从干净工作区构建用户中心时，先构建它使用的 Admin 外壳和共享依赖。

```sh
pnpm --filter-prod '@9z/admin-server...' build
pnpm --filter-prod '@9z/user-center-server...' build
pnpm publish:rsc packages/user-center-server/dist/rsc-publication.json /absolute/path/to/shared/rsc-artifacts
```

共享目录由部署方写入、由 Gateway 读取。分账号运行时，构建和部署都需遵循[共享目录权限](../rsc-shared/README.md#共享目录权限)。将目录放在 `dist/` 外，并确保产物实际所在路径的祖先目录有 Gateway 使用的 Node 运行时依赖，例如将共享卷直接挂载到 Gateway 包目录下的 `rsc-artifacts/`。

服务通过现有 Registry 和公开页面清单接入。同一 Gateway 进程可以加载新服务或新版本。滚动部署期间，仍在提供页面的实例及仍在使用资源的页面所引用的构建需要继续可读。

## 首页装配

首页首尾两个本地 Flight 槽分别渲染页头和页脚。桌面导航与窄屏抽屉共用 Home 返回的链接。站名和页脚文案沿用后台编排，清空页脚文案后保留分隔线和返回顶部链接。中间的正文槽按编排顺序展示，页面布局只设置各槽之间的间距，服务区块的内容与内部排版由发布方负责。

Gateway 通过 [@9z/home-shared](../home-shared/README.md) 向 `home` 发起一次 `navigation.home.resolve`。Home 解析基础内容、服务链接以及已编排的区块。Gateway 将连续的基础内容合并为本地 Flight 槽，独立装配各个 RSC 区块，保留区块单独刷新能力。首页无默认正文。构建未发布、入口缺失或模块归属不符时跳过该区块。

首页可选 RSC 区块使用当前服务快照指定的构建，`rsc.render` 按服务名选择副本。若各副本只支持自己的构建，混合版本部署期间选到其他版本的副本会中断首页或区块的响应流。当前 Admin 注册的首页导航是普通链接。

## 验证

运行根目录的 `pnpm test`。Gateway 的独立路由、RSC 加载和服务不可用测试可以在没有 Home 的情况下运行。设置 `HOME_PG_TEST_URL` 指向隔离的 PostgreSQL，并准备本机 `redis-server` 以验证 Home、Gateway 和 Admin 联调。安装 Google Chrome 后，浏览器测试覆盖 Flight 导航、前进后退、未登录跳转、移动端布局、编辑预览、拖拽排序、保存冲突与公开首页回读。
