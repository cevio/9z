# 简历服务

`@9z/resume-server` 以 `resume` 注册 Ainess Micro 服务。页面、权限、文档校验、快照、链接授权与 PDF 都由本包负责。[迁移手册](../../docs/resume-migration.md)列出完整请求、返回、错误码、旧表定义和搬运步骤。[HTML 设计稿](../../docs/resume-design.html)供页面对照。

## 公开入口

| 入口 | 使用范围 |
| --- | --- |
| `/resume/edit`、`/resume/preview` | 本人编辑和预览，未登录跳转授权中心 |
| `/resume/view/{code}`、`GET /-/resume/pdf/{code}` | 有效持码访问，网页和 PDF 使用同一份公开快照 |
| `/control/resume/manage/list`、`/control/resume/manage/shares` | 全站管理员查阅和筛选。列表支持按版本确认永久删除 |
| `POST /-/resume/…` | [前台 8 项](../../docs/resume-migration.md#51-前台-json-接口)与[后台 5 项](../../docs/resume-migration.md#52-后台管理) JSON 操作。全部要求匹配配置的 Origin |

本人保存（含首次）、删除、创建分享和撤销分享（单条或全部）必须携带 [If-Match 条件](../../docs/resume-migration.md#编辑器的-if-match-条件)。本人读取可以省略该请求头。写入缺少条件或账号、简历不匹配时返回 412，编辑器重新载入。版本冲突返回 409，保留未保存输入。日期和月份通过共享 Calendar、Radix Popover 与 Select 选择，保持原日期字符串格式。

## 配置与启动

先启动 Registry 和配置中心。在配置目录放置已有的 `typeorm.config.yaml` 指向 PostgreSQL，另提供 `resume.config.yaml`，将以下示例替换成浏览器实际访问的站点来源。

```yaml
origin: https://www.example.org
```

简历直接使用 PostgreSQL 的 `resumes`、`resume_snapshots` 和 `resume_shares`。旧数据须按迁移手册核对用户与表结构后单独导入。渲染 PDF 使用包内两种字重的 Noto Sans SC 和随附许可，不请求外部资源。站点会话由 Auth Center 管理，账号与管理员身份由 User Center 提供。Home 和 Admin 接收导航。Gateway 和用户中心需支持本版公开清单与内部账号查询。

从工作区根目录运行以下命令。

```sh
pnpm build
pnpm --filter @9z/resume-server start
```

安装后的命令为 `resume-server`。两个入口均通过 Ainess 加载 `~/.registry/.env` 中的 `REGISTRY_HOST`、`REGISTRY_PORT`，可传 `--env-file`。应用通过 `createResumeApp(address).start()` 启动，服务就绪后监听 Micro 并发布导航。使用 `running.stop()` 停止发布、排空入口、释放配置订阅和数据库连接。

## 验证

准备可创建临时 schema 的隔离 PostgreSQL，设置 `RESUME_PG_TEST_URL`，本机提供 `redis-server` 和 Google Chrome。联调时其他站点服务使用临时 Redis，简历服务不连接 Redis。根目录 `pnpm test` 覆盖构建、类型与测试。已构建后可单独运行 `pnpm --filter @9z/resume-server test`。未设置数据库地址会跳过站点联调。测试启动独立 Registry、配置中心、Gateway 及关联服务，使用临时账号，结束时关闭服务并删除测试 schema。
