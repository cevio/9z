# 控制台服务

- 以 `control` 为 Registry 服务名。`src/app.ts` 装配应用，`src/ainess.config.ts` 是 Ainess CLI 启动入口。Redis 从共享的 `redis.config.yaml` 读取。
- 本包拥有后台导航、控制台总览和 RSC 外壳。导航 Model 负责 Redis 快照读写和修订规则。Micro Controller 负责边界解码、Model 调用编排和返回编码。
- `src/controllers/` 由 Ainess Loader 装配。`*.rsc.ts` 或 `*.rsc.tsx` 提供 `view.*` 流式页面，`*.rpc.ts` 提供数据 RPC。`overview.rsc.ts` 为 `view.overview` 渲染外壳并返回 Flight 流。
- 应用为全部后台页面注册 `src/http/admin-page-access.ts`。页面开始渲染前，Admin 通过授权中心验证 Web 会话，通过用户中心读取当前 `is_admin`。
- 后台导航协议从 `@9z/admin-shared` 导入。内部导航方法 `navigation.list`、`navigation.publish` 分别由 `src/controllers/navigation/` 中的文件定义。控制台导航链接使用 Gateway 的文件路由，直接指向发布服务及其页面路径。
- `src/views/` 放控制台 RSC 组件，`scripts/` 放构建入口。Cordis 外壳服务在启动时读取构建生成的 `dist/rsc-publication.json`。首页入口的注册任务在 Micro 就绪后启动。
- 连接和监听器交给 Ainess 管理。Redis Model 使用单键 Lua 原子提交修订号和快照，导航读取走主节点。
- 变更配置、路由与 RSC 挂载时用真实 Registry、Config Center、Redis 和 Micro 验证。联调入口与路径见 README。
