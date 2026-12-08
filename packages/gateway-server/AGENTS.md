# Gateway Server

- 本包拥有网站的公开 HTTP 入口。它解析 HOM 和上传，按原始命名空间与路径转发，再将 Micro 的结果映射到 HTTP。请求协议和首页导航注册客户端由 `@9z/gateway-shared` 维护。
- Controller 装配请求、调用 Model 并写入响应。上传模块拥有上传文件的暂存和回收。首页导航 Model 负责快照读写和修订号；只使用 Ainess 注入的 Redis，读取和写入各执行一条单键命令。
- View 由受访服务解析，Gateway 按构建生成的 `dist/rsc-mounts.json` 确定产物和服务归属，并挂载 Ainess RSC Host。`control` 和其他页面使用同一个入口，后台子页面的委派归 `admin-server`。Gateway 的 RSC Host、挂载清单读取、浏览器水合入口和页面布局放在 `src/views/`。
- `scripts/build-rsc-mounts.ts` 在工作区构建后汇总微服务的 RSC 发布信息，将验证过的产物和挂载清单随 Gateway 一起打包。
- `src/controllers/` 只放 Loader 装配的 HTTP 和 Micro 路由文件，分别使用 `*.controller.ts` 和 `*.rpc.ts`。HTTP 适配和 HOM、上传共用的请求处理放在 `src/http/`。路由匹配适配与原始请求目标解析各有独立文件。HTTP Controller 从 Ainess 路由参数读取服务名，从原始请求目标提取要转发的路径。
- 生产入口通过 `ainess start` 启动。配置和验收步骤见 [README.md](README.md)。修改装配、路由、上传或 Redis 后从公开入口验证；涉及 Redis 集群的变更用真实 Redis Cluster 验证。
