# Gateway Server

- 本包拥有网站的公开 HTTP 入口。它解析 View、HOM 和上传，按原始命名空间与路径计算 RPC 方法，依据目标服务发布的 HOM Controller 清单决定是否转发，再将 Micro 的结果映射到 HTTP。请求协议、公开清单和首页导航注册客户端由 `@9z/gateway-shared` 维护。
- 路由 Controller 调用 `src/http/` 的 HTTP 和 RPC 适配层。适配层负责转发、编解码、传输错误映射和上传文件的暂存及回收。首页导航 Model 负责快照读写和修订号，使用 Ainess 注入的 Redis，读取和写入各执行一条单键命令。
- View 由目标服务的命名 RPC 返回。Gateway 按构建生成的 `dist/rsc-mounts.json` 确定产物和服务归属，并挂载 Ainess RSC Host。`createGatewayApp()` 提供站点视图挂载选项，`src/ainess.config.ts` 负责装配本站点的布局。Gateway 的 RSC Host、挂载清单读取、浏览器水合入口和布局装配放在 `src/views/`。
- 首页导航使用 `@9z/ui-shared` 的链接组件。`src/views/tailwind.css` 由 `scripts/build-browser.ts` 编译为首页样式，和浏览器入口一起打包。
- `scripts/build-rsc-mounts.ts` 接收工作区选择的 RSC 发布清单，将验证过的产物和挂载清单随 Gateway 一起打包。
- `src/controllers/` 只放 Loader 装配的 HTTP 和 Micro 路由文件，分别使用 `*.controller.ts` 和 `*.rpc.ts`。HTTP 适配和 HOM、上传共用的请求处理放在 `src/http/`。路由匹配适配与原始请求目标解析各有独立文件。普通、`/-`、`/~` 入口均从 Ainess 路由参数读取服务名，从原始请求目标提取要转发的路径，由路径按根规则直接得出 RPC 方法。
- 生产入口通过 `ainess start` 启动。配置和验收步骤见 [README.md](README.md)。修改装配、路由、上传或 Redis 后从公开入口验证；涉及 Redis 集群的变更用真实 Redis Cluster 验证。
