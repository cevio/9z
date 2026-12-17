# 资源服务

- 包和命令名为 resources-server，Registry 服务名为 resource。按根目录的 Ainess 约定启动和停机。
- src/controllers 按路由装配，src/http 处理请求、跨服务调用和流响应。src/protocol 维护输入和页面契约，src/models 负责真实归属、授权和事务，src/entities 只保存本领域表结构。禁止接收浏览器自报的操作者或管理员标志。
- src/services 发布后台导航和 RSC 构建。src/views 的管理页面复用 ControlShell 和共享组件。访客页使用 @9z/ui-shared、@radix-ui/react-icons 和 @9z/home-shared/site-footer 的 SiteFooter，栏目配色和旧版布局限定在访客目录与其弹窗中。
- 使用 RESOURCES_PG_TEST_URL 指向可创建临时 schema 的隔离库，运行本包测试。涉及权限时同时检查公开页面、后台页面和直接 API 调用。
