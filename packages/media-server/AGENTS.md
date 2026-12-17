# 媒体服务

- 包名为 `@9z/media-server`，命令名为 `media-server`，Registry 名为 `media`。遵守根目录指引和[服务契约](README.md)。
- `src/controllers/` 声明具名页面、公开 HOM，以及配置描述、首页渲染和预览的内部 Micro 入口。`src/http/` 编排授权中心、用户中心和 Admin 的调用，负责请求及响应转换。浏览器提交的账号只能用于核对或指定授权对象。操作者来自已验证的 Web 会话和实时账号等级。
- `src/models/` 用 Ainess Model 维护授权、所有者约束、可见性、上传、转换和故障恢复。`src/entities/` 只声明媒体表。`src/services/` 管理存储、FFmpeg、后台调度、页面构建和导航的生命周期。清理与转换不暴露为外部维护接口。
- `src/protocol/` 定义页面参数、路径和共享展示数据。`src/views/` 复用共享 UI 和 Admin 的公开外壳。前后台均在本包独立构建，不向 Gateway 加入媒体特例。
- `media.config.yaml` 提供绝对路径 `storageRoot`。使用站点 PostgreSQL 配置，单实例写入，保留目录绑定和文件权限。停机排空任务后再释放存储。历史归属和旧设备信息不属于新站授权依据。
- 在隔离 PostgreSQL 上设置 `MEDIA_PG_TEST_URL`，准备 Redis、Chrome 和 FFmpeg。根目录运行 `pnpm test`。修改权限或传输时，覆盖登录、普通成员和管理员按账号授权及隔离、普通成员禁止进入后台、媒体后台仅限超级管理员、匿名外链、撤权、分片、断连、Range 和真实浏览器入口。
