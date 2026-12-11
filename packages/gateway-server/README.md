# @9z/gateway-server

网站统一 HTTP 入口。它挂载首页、转发请求，并使用 Ainess RSC Host 将其他微服务的 Flight 流输出为首屏 HTML 或导航响应。

| HTTP | 接收方 |
| --- | --- |
| `/-/{namespace}/{...paths}` | 接收 JSON 或 multipart，由同一个命名 RPC 处理，上传请求携带暂存文件引用 |
| `GET`、`HEAD` `/{namespace}/{...paths}` | 调用目标服务的 `view.*` 页面方法，读取响应状态和 Flight 流 |
| `GET`、`HEAD` `/` | 提供已发布的首页导航和已挂载的首页 RSC 贡献 |

`namespace` 原样匹配 Registry 服务名。Gateway 将静态路径段用 `.` 拼接。页面入口优先调用 `view.<路径>`，API 入口调用 `<路径>`。例如 `/user-center/login` 调用 `view.login`，`/-/user-center/login` 调用 `login`。已公开作用域的服务可以接收未匹配的嵌套页面，继续处理剩余路径。Gateway 按公开清单选择方法，无可用入口时返回 404。`/-/rsc` 提供 RSC 运行资源。

Gateway 根据入口选择 View 或 HOM 编码，RPC 请求用 `kind: 'view'` 和 `kind: 'hom'` 区分两种协议。请求仍携带完整请求目标、HTTP 方法和查询参数。网关的发送、接收和响应转换由 `src/http/` 负责。

页面所属服务在 `view.*` 中执行访问校验，生成包含自身布局和页面内容的 Flight 流。Gateway 验证流使用的构建和入口归属。经过作用域分流的页面按校验后的服务链末端检查归属。Ainess RSC Host 据此输出首屏 HTML 或站内导航响应。程序化宿主可通过 `createGatewayApp()` 的 `views` 选项装配宿主布局与对应的浏览器入口。

页面服务可在原命名方法上返回错误状态和错误页 Flight 流。Gateway 用原始状态输出 HTML，并保留 Flight 请求的错误状态。页面方法未发布或服务无法连接时，Gateway 直接返回路由或传输状态。

页面沿用 Ainess 的 `HEAD` 回退，复用 `GET` 路由并只返回响应头。Gateway 继续传递原始 HTTP 方法，由目标 RPC 决定具体处理行为。

HTTP、页面与 Micro Controller 共用 `src/controllers/`。HTTP Controller 从原始请求目标读取服务名和路径。本站首页的页面入口是 `index.rsc.ts`，由本地 HTTP Controller 装配。

## 配置与启动

### `gateway.config.yaml`

将文件放在 Ainess 配置中心的配置目录，默认是 `~/.registry/configs/`。最小配置包含 HTTP 端口和上传暂存目录。

```yaml
http:
  port: 3000
  uploadDirectory: /absolute/path/to/shared/uploads
```

完整结构如下。`port` 和 `uploadDirectory` 必填，其余字段均可省略，下例给出了默认值。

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
```

监听器读取 `http.port` 和 `http.shutdownTimeoutMs`。上传暂存目录必须是绝对路径。`maxJsonBytes` 的默认值为 65,524 字节。序列化后的 HOM 和 View 请求超出目标 RPC 方法的载荷上限时，Gateway 返回 413。

### 启动

先启动 Ainess Registry 和配置中心。所有服务从配置中心目录下共用的 `redis.config.yaml` 读取 Redis 配置。单节点在顶层使用 `host`、`port`，需要认证时填写 `password`。Redis Cluster 使用 `startupNodes`，节点密码放在 `clusterOptions.redisOptions.password`。

```sh
pnpm build
pnpm --filter @9z/gateway-server start
```

`start` script 和 `gateway-server` bin 共用一个 Commander 入口，由 `ainess start` 加载 `~/.registry/.env`。从仓库根目录执行 `pnpm --filter @9z/gateway-server start --env-file ./local.env` 可以指定根目录下的环境文件。bin 安装到 `PATH` 后可直接执行 `gateway-server --env-file ./local.env`。

用 `REGISTRY_HOST` 和 `REGISTRY_PORT` 引导 Registry 连接。本机默认 `127.0.0.1:9900`。HTTP 监听 `127.0.0.1`，端口从配置中心取得。Micro 监听地址优先读取 `MICRO_HOST`，省略时由 Ainess 自动选择 IP，端口由系统分配。Redis 由配置中心更新。上传目录、上传限额和 RSC 产物在启动时装配。Redis 就绪后才启动 HTTP 和 Micro 监听。

上传回传的 `fileKey` 相对于共享暂存目录。处理方的副本需要能读取 Gateway 写入的文件。同机默认以同一个系统用户运行。

仓库根目录的 `pnpm build` 在服务构建后运行根目录的 `build:rsc-mounts`。根 `package.json` 选择站点的 RSC 发布清单并将路径传给 Gateway 的 `scripts/build-rsc-mounts.ts`。脚本校验并复制产物到 `dist/rsc/`，生成记录挂载路径 `rsc/<moduleId>/<buildId>` 和 Micro 服务名的 `dist/rsc-mounts.json`。Gateway 启动时根据清单验证并挂载构建。部署时使用同一次构建的 Gateway 和所选服务产物。浏览器文件位于 `/-/rsc/client/`，构建资源位于 `/-/rsc/assets/`。

从旧版页面 RPC 迁移且工作树保留旧 `dist/` 时，在首次运行 `pnpm build` 前删除下列构建产物。路径相对于各包的 `dist/controllers/`，每项删除对应的 `.js` 和 `.d.ts`。残留的旧页面 RPC 会在加载时引用已移除的编码函数，旧渲染接口也会被加载。

| 包 | 旧产物 |
| --- | --- |
| `admin-server` | `overview.rpc`、`rsc/render.rpc`、`~/navigation/list.rpc`、`~/navigation/publish.rpc` |
| `auth-center-server` | `start.rpc`、`continue.rpc`、`rsc/render.rpc` |
| `user-center-server` | `rsc/render.rpc` |

构建完成后运行 `pnpm --filter @9z/gateway-server pack`，在同一工作树内依次执行构建和打包。`prepack` 校验挂载清单引用的产物，每个 RSC 模块只收录清单指定的一份。本地 `dist/rsc/` 保留历史构建。

## 验证

运行根目录的 `pnpm test`。Gateway 测试覆盖真实 HTTP/Micro 路由、文件上传、配置中心启动和 Redis 共享导航。运行 Redis 集成测试需要本机可执行的 `redis-server`。
