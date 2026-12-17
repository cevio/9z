# 简历服务开发指引

- 先读[仓库指引](../../AGENTS.md)、[本包说明](README.md)与[迁移手册](../../docs/resume-migration.md)。页面以[设计稿](../../docs/resume-design.html)的编辑、访客和管理场景为准。设计稿切换控件只用于演示。通过 `@9z/ui-shared` 使用 Radix UI 和 shadcn/ui，后台复用 `@9z/admin-server/layout`。
- `src/controllers` 提供公开路由，`src/http` 处理会话、账号查询、页面装配和响应。本人身份来自授权中心。后台查阅和删除均检查当前超级管理员权限。持码读取独立校验有效期与撤销状态，网页和 PDF 不依赖用户中心。
- `src/protocol` 维护文档、公开投影和接口类型，`src/models` 管理版本、归属、并发与持久化，`src/entities` 对齐旧站三表。保留 JSON 语义、唯一约束和级联关系。业务数据直接读写 PostgreSQL。分享记录只保存码摘要，禁止将明文码、Cookie、草稿或完整链接写入日志和测试输出。
- `src/services` 管理 RSC 产物和导航发布，`src/views` 提供页面，`src/pdf` 只从公开文档生成 A4 附件。构建随包交付字体和许可。停止服务时取消导航发布及重试，生命周期由 Ainess 管理。
- 行为变更先在 `test/` 复现。按 README 用隔离数据库跑真实 Gateway、浏览器及 PostgreSQL 测试。修改传输时同时检查普通 HOM、大草稿、二进制下载、取消和错误。涉及页面时对照桌面和窄屏设计稿。打包核对 RSC 发布清单、选中构建及字体。
