# 后台导航共享协议

- 本包维护后台导航快照的 RPC 操作名、编解码和调用函数。使用 Ainess Micro 公开接口调用 `control`。`./layout` 提供站点按需装配的控制台布局，供服务端和浏览器复用。
- 快照面向发布方及接收方共用，服务名复用 `@9z/gateway-shared` 的路由契约。变更提交规则时，与 `admin-server` 的接收和存储行为一起验证。
- 在本包测试协议。控制台路由、Redis 和外壳 RSC 由 `admin-server` 维护。
