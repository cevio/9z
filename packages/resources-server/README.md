# @9z/resources-server

Ainess 服务名为 `resource`。本包维护资源大组、分类、资源和成员权限，提供访客目录和后台管理。旧站字段上限、排序、启停、链接和迁库核对见[迁移手册](../../docs/resources-migration.md)。

## 入口

| 地址 | 使用方式 |
| --- | --- |
| `/resource/view/edu` | 匿名访问大组。可用 `q` 搜索标题和说明 |
| `/resource/view/edu/science` | 匿名访问分类。可选 `q`、`page`、`size`，默认第 1 页、20 条 |
| `/control/resource/manage/directory/groups` | 大组、设置和成员权限 |
| `/control/resource/manage/directory/categories` | 选择大组，按 `projectId` 维护分类 |
| `/control/resource/manage/directory/entries` | 在组内按 `categoryId` 和 `q` 筛选资源，编辑有序入口 |

后台列表用 `page` 和 `limit` 分页，详情与编辑在列表内打开。访客与管理页均使用 `@9z/ui-shared`，由资源服务独立构建并通过同一份 RSC 发布清单交付。访客页使用 Radix Icons 和固定浅色，栏目主题只作用于目录与入口弹窗。后台复用 `@9z/admin-server/layout`、Lucide 和共享分页。

访客页从同一快照生成正文与元信息，只有大组、分类和资源都启用时才公开资源。大组、搜索和分类页复用 `@9z/home-shared/site-footer` 的 `SiteFooter`。页面通过 `resolveHome` 取得站点信息，只传递 `site` 给页脚。Home 的 RPC 不可用时，页脚使用已订阅的站名和站点默认值，目录仍可浏览。

## 首页展示

服务启动及大组新建、修改、删除提交后，资源服务向 Home 发布每个启用大组的可选区块。区块 ID 使用大组 UUID，改名或修改 slug 不影响位置。停用时撤回，重新启用后已有引用恢复。发布与后台导航独立重试，不阻塞大组保存。超级管理员在 `/control/overview` 添加并保存后才会出现在首页。

「设置 → 资源 · 首页展示」由资源服务发布为 `resource.home`。每类数量 `limit` 默认「沿用大组设置」，使用各大组的 `previewLimit`，也可统一选择 1 至 12。分类内排序 `order` 默认「目录排序」，可改为「最新添加」。设置下发后在下次首页与编排预览生效，访客目录继续按大组设置展示。

内部 `navigation.home.preview` 和 `rsc.render` 只读取大组、分类、资源均启用的内容。按目录顺序展示非空分类，按分类独立取前若干条。目录排序依次使用排序值升序、创建时间降序、ID 升序。「最新添加」忽略排序值。支持图片的大组显示已有封面。单链接直接打开，多链接进入该分类按标题搜索。空大组在首页隐藏，编排仍保留位置。

## 身份和授权

Admin 校验登录、后台准入和已发布路径。管理页面与 API 在资源服务中分别向授权中心核实会话，用用户中心的 `getUserLevel()` 查当前等级。0 禁止进入，1 只管理获授权的大组，2 管理全部大组。仅 2 可以新建大组、删除空大组和在「大组 → 成员权限」按账号授权。成员弹窗默认列出全部等级 1 管理员，含未授权账号。「已授权管理员」只列出其中已有本组授权的人。昵称和邮箱由用户中心的 `adminAccounts()` 批量提供，普通内容读写不查询成员资料。角色变更见[用户中心](../user-center-server/README.md#账号等级升级)。

`resource_members` 按大组和用户 UUID 保存权限。降为 0 即失去访问权，已存授权保留，再次提升后恢复。删除空大组会级联删除对应授权。旧 MCP 权限不参与判断。

| 权限 | 操作 |
| --- | --- |
| `read` 查看 | 查看本组内容，含停用记录。所有其他权限均需查看 |
| `settings` 设置 | 修改大组信息和展示设置 |
| `category` 分类 | 创建和编辑本组分类 |
| `edit` 资源编辑 | 创建和编辑资源，切换本组内的分类 |
| `toggle` 启停 | 调整启用状态。新建即启用、修改或删除已启用内容还需此权限 |
| `delete` 删除 | 永久删除资源和空分类 |

每次写入由 Model 锁定所属大组，读取当前授权、真实父子关系和对象状态。授权变更共用该锁。分类总数上限 64，停用分类也计入。非空大组和非空分类禁止删除。组间禁止移动。访问身份和账号资料在事务外查询，身份服务出错时管理请求失败，访客查询独立可用。

## HTTP 接口

接口使用 `POST` 和 JSON 请求体。管理操作要求同源 Web 会话。成功为 200 和 `{ data }`，字段无效 400、无会话 401、无权限 403、目标不存在或父级不匹配 404、方法不符 405、唯一性冲突或超限 409、依赖不可用 503。文本须是有效 Unicode，不能含空字符（U+0000）。已存数据不符合约定时返回 503。写入结果不明时先回读，避免重复操作。表单保存成功后若回读失败，「重新读取」只按已保存的 ID 查询详情。

- `/-/resource/public/links` 接收 `{ projectId, id }`，按当前三级可见性返回有序入口。单入口直接打开，多入口在弹窗打开时查询，关闭或切换时取消在途请求。
- `/-/resource/manage/{groups,categories,entries}/{list,read,create,update,delete}` 提供三层操作。大组以 `id` 定位，分类和资源操作另需所属 `projectId`。创建资源必填 `categoryId`。更新只提交变更字段，修改 `links` 需提交完整顺序。删除返回 `{ id, deleted: true }`。字段见[输入契约](src/protocol/schema.ts)。
- 列表参数为 `page`、`size`，资源列表支持 `categoryId` 和 `query`。返回 `{ items, total, page, size }`。长列表和入口详情使用 ServerStream。资源创建、更新使用 Bidi，JSON 上限 256 KiB，由现有 HOM 适配层分帧。
- `/-/resource/manage/members/list` 接收 `{ projectId, page? }`，列出本组已授权管理员。`members/search` 接收 `{ projectId, keyword?, after? }`，默认列出全部管理员，可按昵称或邮箱搜索，用返回的 `after` 取下一页。两者只返回等级 1，每页最多 10 人，返回账号 `userId`、`nickname`、`email` 和本组 `permissions`。昵称为空时显示邮箱。
- `/-/resource/manage/members/save` 接收 `{ projectId, userId, permissions }`，整组替换该成员的勾选项，空数组表示撤销，返回回读的权限数组。保存和撤销均重新核对目标账号等级，目标不存在或等级不为 1 时返回 404，保留原授权。

## 运行和验证

在工作区根目录运行 `pnpm build`，再运行 `pnpm --filter @9z/resources-server start`。同名命令 `resources-server` 使用相同入口。默认从 `~/.registry/.env` 读取 `REGISTRY_HOST`、`REGISTRY_PORT`，可用 `--env-file` 指定文件。配置中心的 `typeorm.config.yaml` 指向 PostgreSQL。空库可启用实体同步。已有数据按迁移手册核对，服务启动不读取旧库。

公开函数 `createResourcesApp(address)` 装配服务。调用 `.start()` 后由 Micro 注册公开清单和 RSC 产物接口。服务向 Admin 发布分组，暂时不可达时退避重试，停机通过 `running.stop()` 排空请求、取消发布任务并释放连接。访问站点需要 Gateway 和 Registry，后台另需 Admin、授权中心、用户中心及其依赖。Home 提供站点信息与前台导航。

设置 `RESOURCES_PG_TEST_URL` 指向能创建临时 schema 的隔离 PostgreSQL，安装本机 Chrome 和 Redis 后执行 `pnpm --filter @9z/resources-server test`。可通过 `RESOURCES_TEST_REDIS_NODES` 指定隔离集群的启动节点 JSON 数组。测试启动真实服务，验证直达、权限、并发、分帧、浏览器交互和停机。根目录 `pnpm test` 覆盖工作区构建、类型检查与回归。构建后在本包目录执行 `pnpm pack`，由 prepack 选取发布清单对应产物。
