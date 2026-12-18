# @9z/gateway-server

网站统一 HTTP 入口。它挂载首页、转发请求，并使用 Ainess RSC Host 将其他微服务的 Flight 流输出为首屏 HTML 或导航响应。

| HTTP | 接收方 |
| --- | --- |
| `/-/{namespace}/{...paths}` | 接收 JSON 或 multipart，由同一个命名 RPC 处理，文件字节随 RPC 输入流传输 |
| `GET`、`HEAD` `/{namespace}/{...paths}` | 调用目标服务的 `view.*` 页面方法，读取响应状态和 Flight 流 |
| `GET`、`HEAD` `/` | 从 Home 读取有序页面数据，装配本地内容与已选的服务区块 |

`namespace` 原样匹配 Registry 服务名。Gateway 将静态路径段用 `.` 拼接。页面入口优先调用 `view.<路径>`，API 入口调用 `<路径>`。例如 `/user-center/login` 调用 `view.login`，`/-/user-center/login` 调用 `login`。已公开作用域的服务可以接收未匹配的嵌套页面，继续处理剩余路径。Gateway 按公开清单选择方法，无可用入口时返回 404。`/-/rsc` 提供 RSC 运行资源。

Gateway 根据入口选择 View 或 HOM 编码，RPC 请求用 `kind: 'view'` 和 `kind: 'hom'` 区分两种协议。请求仍携带完整请求目标、HTTP 方法和查询参数。网关的发送、接收和响应转换由 `src/http/` 负责。

页面所属服务在 `view.*` 中执行访问校验，将生成的 Flight 流和确切的 `moduleId`、`buildId`、`entryId` 一起返回。Gateway 按最终响应的服务检查归属，从本机缓存或该服务的匹配实例按需加载同一版本。Ainess RSC Host 据此输出首屏 HTML 或站内导航响应，并在浏览器直接请求指定版本的资源时按需加载。程序化宿主可通过 `createGatewayApp()` 的 `views` 选项装配宿主布局与对应的浏览器入口。

页面服务可在原命名方法上返回错误状态和错误页 Flight 流。Gateway 用原始状态输出 HTML，并保留 Flight 请求的错误状态。页面方法未发布或服务无法连接时，Gateway 直接返回路由或传输状态。

首访和刷新时浏览器加载 HTML。Gateway 使用 Ainess RSC Host 的 `maxInlineFlightBytes`，全站每份首屏文档的原始内联 Flight 合计上限为 16 MiB。该值只影响首屏响应，HTTP 请求和单次 RPC 帧仍使用各自的限制。水合完成后，默认浏览器入口通过 `root.navigate()` 加载普通站内页面链接，成功后写入浏览器历史。前进和后退按当前地址请求 Flight，不新增历史记录。连续切换时取消上一次尚未完成的请求。需要 HTTP 重定向或显示错误页时，由浏览器直接打开目标地址。

带 `target` 的链接（包括 `target="_self"`）、下载、外链、带片段的链接和修饰键点击保留浏览器行为。业务代码通过 `location.assign()`、`location.replace()` 发起的跳转不经过链接处理。

页面沿用 Ainess 的 `HEAD` 回退，复用 `GET` 路由并只返回响应头。Gateway 继续传递原始 HTTP 方法，由目标 RPC 决定具体处理行为。

HTTP、页面与 Micro Controller 共用 `src/controllers/`。HTTP Controller 从原始请求目标读取服务名和路径。本站首页的页面入口是 `index.rsc.ts`，由本地 HTTP Controller 装配。

## 配置与启动

### `gateway.config.yaml`

一键初始化时，`9z setup` 调用 `gateway-server setup --init`，已有 `gateway.config.yaml` 时直接跳过。

运行 `gateway-server setup` 或 `9z setup @9z/gateway-server`。HTTP 端口建议值为 3000，允许填 0。暂存目录填写 Gateway 所在机器的绝对路径。跳过高级参数时保留已有值，其余采用服务默认值。启用 MCP 时填写规范来源，例如 `https://example.org`。Gateway 和授权中心共同读取这里的 `mcp.origin`。

将文件放在 Ainess 配置中心的配置目录，默认是 `~/.registry/configs/`。最小配置包含 HTTP 端口和上传暂存目录。

```yaml
http:
  port: 3000
  uploadDirectory: /absolute/path/to/local/uploads
```

完整结构如下。`port` 和 `uploadDirectory` 必填，其余字段均可省略，下例给出了默认值。

```yaml
http:
  port: 3000                             # HTTP 端口。使用 0 时由系统分配
  uploadDirectory: /absolute/path/to/local/uploads
  shutdownTimeoutMs: 30000               # HTTP 停机时等待请求排空的时限，毫秒
  maxJsonBytes: 65524                    # JSON 请求体上限，字节
  maxUploadBytes: 33554432               # 整个 multipart 请求体上限，32 MiB
  maxUploadFileBytes: 16777216           # 单个上传文件上限，16 MiB
  maxUploadFiles: 8                      # 每次上传的文件数上限
  maxUploadFields: 32                    # 每次上传的文本字段数上限
  maxUploadFieldBytes: 8192              # 单个文本字段上限，8 KiB
  uploadReceiveTimeoutMs: 300000         # 接收上传的时限，5 分钟
  uploadTtlMs: 900000                    # 异常遗留文件的过期时间，15 分钟
```

监听器读取 `http.port` 和 `http.shutdownTimeoutMs`。上传暂存目录必须是绝对路径。`maxJsonBytes` 的默认值为 65,524 字节。序列化后的 HOM 和 View 请求超出目标 RPC 方法的载荷上限时，Gateway 返回 413。

显式发布 `RpcMode.Bidi` 和 `maxJsonBytes` 的方法按自己的 JSON 字节上限接收请求，HOM 元信息仍受方法请求帧上限约束。公开的二进制服务端流可使用单个动态尾段。Gateway 将通过校验的附件元信息转换为下载头，按流传输文件并设置 `private, no-store`。显式声明 `streamed: true` 的通用流还支持大文件、内联、ETag、HEAD 和单段 206 响应。目标服务处理文件授权和 Range，Gateway 根据已经校验的首帧设置状态、长度与响应头，HEAD 结束帧读取且不发送正文。详见[公开 HOM 清单](../gateway-shared/README.md#具名-controller)。

### 启动

先启动 Ainess Registry 和配置中心。Gateway 直接读取 `gateway.config.yaml`。首页依赖 [Home 服务](../home-server/README.md)，Home 使用 PostgreSQL 和 Redis。两个服务可分别启动，Home 尚未注册时首页返回 503，其他服务仍可独立访问。

```sh
pnpm build
pnpm --filter @9z/gateway-server start
```

`start` script 和 `gateway-server` bin 共用一个 Commander 入口，由 `ainess start` 加载 `~/.registry/.env`。从仓库根目录执行 `pnpm --filter @9z/gateway-server start --env-file ./local.env` 可以指定根目录下的环境文件。bin 安装到 `PATH` 后可直接执行 `gateway-server --env-file ./local.env`。

用 `REGISTRY_HOST` 和 `REGISTRY_PORT` 引导 Registry 连接。本机默认 `127.0.0.1:9900`。HTTP 监听 `127.0.0.1`，端口从配置中心取得。Micro 监听地址优先读取 `MICRO_HOST`，省略时由 Ainess 自动选择 IP，端口由系统分配。上传目录和上传限额在启动时读取。

`http.uploadDirectory` 是当前 Gateway 的本机暂存目录。服务通过 `RpcMode.ClientStream` 接收文件，上传时只传元数据和字节，不共享文件系统。请求成功、失败或取消时由 Gateway 清理。定时回收异常遗留的目录，活跃传输不受清理时限影响。

### RSC 发布

Gateway 的常规 `build` 先删除本包的 `dist/`，再生成代码、浏览器资源和本地首页 RSC 产物。构建完成后运行 `pnpm --filter @9z/gateway-server pack`，`prepack` 只收录 `dist/home-publication.json` 指定的首页构建。

Gateway 用 esbuild 压缩 `/-/rsc/client/` 下的浏览器脚本。`runtime.js` 集中打包 React、React DOM 和 React DOM Client，宿主入口 `entry.js` 和页面通过 import map 加载的 React 模块复用同一份实例。两个 JSX 运行时按需独立加载。

页面构建资源位于 `/-/rsc/assets/<moduleId>/<buildId>/`。首屏和站内导航加载的脚本统一使用 `.js` ESM。服务端和私有 SSR 入口保留 `.mjs`，不向浏览器公开。

页面服务的 npm 包包含 `dist/rsc-publication.json` 和选中的构建。只需在各机器上安装并启动对应的服务命令，让它们接入同一个 Registry。Gateway 只需要可写的用户主目录和到页面服务的 Micro 连接。上传使用上面的本机暂存目录。

1. 页面服务通过 `@9z/rsc-shared` [自动挂载内部产物接口](../rsc-shared/README.md#构建与装配)，提供包内构建。各版本使用独立的安装目录和构建 ID。
2. 启动时 Gateway 装配本地首页。收到页面、首页区块或资源请求后，按 `moduleId/buildId` 查内存、`~/.registry/cache/personal-website/rsc/` 和服务实例。页面鉴权和 Flight 渲染仍由业务服务完成。首屏需要客户端组件时，Gateway 才按需导入该版本的 SSR 代码。缓存中的 React 和 React DOM 从 Gateway 安装包解析。
3. 系统信任内部 Registry、Micro 网络和发布链。只有可信发布方可以注册页面服务和写入本机缓存。哈希校验检查完整性，无法证明发布方身份。详见[传输与缓存契约](../rsc-shared/README.md)。
4. 缓存保留已加载版本，停机后可按部署需要清理。若旧版本所有实例已下线且本机没有缓存，旧资源返回 404。用户手动刷新页面即可请求在线版本。浏览器收到页面元数据后若加载资源失败，保留当前文档，不自动重载或重放操作。业务页面引用缺失构建或未知入口时，Gateway 关闭 Flight 流并返回 502。

## 首页装配

首页样式由 `src/views/home-client.ts` 引入，记录在首页构建的 `manifest.styles` 中。RSC Host 为首次访问输出样式链接，在站内导航、后退和前进时随页面切换样式。浏览器公共入口只提供共享脚本。

首页首尾两个本地 Flight 槽分别渲染页头和页脚。首页与个人信息页共用 `SitePageHeader` 和 `AccountMenu`。桌面胶囊导航与窄屏菜单按 Home 返回的顺序显示所有服务链接。分隔线右侧的账号入口独立于服务列表。首页使用 Home 返回的 `site` 快照提供品牌、标题、关键词、规范网址、分享信息和共用页脚。公开网址不参与 MCP 或通行密钥来源校验。中间的正文槽按编排顺序展示。未填写的站点介绍在正文分段前省略。正文以站点介绍或手写标题开头时，首节使用大标题。公开邮箱和社交平台在介绍与页脚之间择一展示，页脚同时按设置呈现建站日期、许可、版权、备案与附加链接。分栏按保存的宽度比例排列，窄屏按栏纵向显示。服务区块单独占一行，内容与内部排版由发布方负责。

首页同时用 `resolveHomeAccount` 按当前请求读取账号区。无有效会话显示登录链接，已登录时显示头像和昵称，头像缺失或加载失败时使用默认用户图标。账号菜单与后台共用下拉面板，提供「修改个人信息」和「退出登录」。确认退出后才发送退出请求，失败时可重试。账号服务不可用时首页仍可阅读。HTML 和 Flight 响应均使用 `Cache-Control: no-store`，账号信息仅用于本次页头，不传入正文区块。

Gateway 通过 [@9z/home-shared](../home-shared/README.md) 向 `home` 发起一次 `navigation.home.resolve`。Home 解析基础内容、服务链接以及已编排的区块。Gateway 将连续的基础内容合并为本地 Flight 槽，独立装配各个 RSC 区块，保留区块单独刷新能力。首页无默认正文。构建未发布、入口缺失或模块归属不符时跳过该区块。

首页可选 RSC 区块使用当前服务快照指定的构建。Gateway 向每个已核实的目标传入 `input: { id }`，允许同一个构建入口按已发布 ID 渲染多个区块。空结果不占用版面。`rsc.render` 通过按构建区分的 Micro 路由选择匹配副本。当前 Admin 注册的首页导航是普通链接。

## 验证

运行根目录的 `pnpm test`。Gateway 的独立路由、RSC 加载和服务不可用测试可以在没有 Home 的情况下运行。设置 `HOME_PG_TEST_URL` 指向隔离的 PostgreSQL，并准备本机 `redis-server` 以验证 Home、Gateway 和 Admin 联调。安装 Google Chrome 后，浏览器测试覆盖 Flight 导航、前进后退、未登录跳转、移动端布局、编辑预览、拖拽排序、保存冲突与公开首页回读。

## MCP OAuth

在 HTTP 装配中由 `@9z/mcp-shared/http` 的 `createMicroEndpoint` 接管 MCP、OAuth 及发现路径。`gateway.mcp.origin` 未配置时不启用。保留原始凭证选择，拒绝重复或被 Connection 声明为逐跳的 Authorization，不允许降级到 Cookie。 详见[权限与接入步骤](../../docs/mcp-oauth.md)。
