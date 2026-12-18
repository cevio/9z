# 个人媒体

`@9z/media-server` 通过 Ainess 注册为 `media`。服务提供个人媒体库、分片上传、标签、视频转换、按文件公开和管理后台。应用入口为 `createMediaApp(address)`。页面和公开 API 经 Gateway 调用，内部维护任务不在公开清单中。

## 使用与权限

| 身份 | 个人媒体 | 后台「媒体」 |
| --- | --- | --- |
| 未登录 | 私有页面引导登录。持有效外链可加载指定文件 | 不可用 |
| 普通成员 0 | 需超级管理员单独开通。只能查看和操作本人媒体 | 不可进入站点后台 |
| 管理员 1 | 需超级管理员单独开通。只能查看和操作本人媒体 | 不可使用媒体后台，其他后台权限不变 |
| 超级管理员 2 | 自动开通。个人库保留自己的上传和标签 | 可查看所有上传、预览私密文件、下载原件、推荐或取消推荐公开内容、开通或撤销普通成员和管理员的使用权限 |

媒体授权绑定账号。普通成员与管理员之间的等级变更保留原授权状态，未开通的账号仍需单独授权。媒体授权不改变站点后台准入权限。

首页的「媒体」链接指向 `/media/library`。未登录时进入站点统一登录流程，登录后返回原页面。未经授权的已登录用户访问前台会得到 403 页面，可核对账号、重新检查权限或确认退出。后台导航使用 Admin 发布的完整菜单，页面和接口由媒体服务独立判权。超级管理员可跨用户查看和推荐公开内容。修改标签、删除、转换控制及开关外链由文件所有者执行。

新文件始终私密。用户在预览下方的可见性菜单确认公开后，可以复制独立随机链接。外链只返回该图片原件或视频的 MP4 播放副本，不提供文件信息页、账号、列表或标签。原图保留原始元数据。视频尚未转换成功时不会提供视频原件。改回私密、删除文件或撤销使用权限后，旧链接永久失效。重新授权不恢复旧链接，重新公开会生成新标识。撤权保留已上传文件。已经被外部保存的副本无法收回。

前后台页面初次加载和恢复焦点时核对账号、等级和使用权限。复核期间保留当前画面和弹窗，新发起的媒体编辑和授权操作等待复核结果。在其他标签页换号或退出后，切回时可能短暂看到上一账号的内容，包括媒体后台已打开的私密预览。确认换号、等级变化或失去权限后，页面清除旧内容、停止未完成的请求并按当前会话重新加载。复核失败或超过 5 秒时清除旧内容并提供重试入口。

所有文件请求仍由服务端单独鉴权。外部站点只能使用公开链接，不能借浏览器携带的登录信息嵌入私密内容。

## 页面

媒体前台复用站点页头和账号菜单。站点导航来自 Home 已发布的链接，Home 暂时不可用时仍保留首页和账号入口。超级管理员可从账号菜单进入「全部上传」。退出需确认，确认后停止当前传输。

通过授权后，第二行提供媒体库、图片、视频和标签导航。窄屏下筛选项独立成行，上传页隐藏重复的上传入口。未授权页只显示站点页头和权限提示。

图片预览和视频播放都在列表内完成。缩略带下的文件信息面板默认展开，显示格式、图片尺寸或视频时长、大小、上传时间、标签和可见范围。时长来自当前播放器加载的元数据。收起面板后仍可下载原件，或通过「更多」编辑标签、获取已公开文件的外链和删除文件。前台只有标签页接受 `id` 查询参数。

| 地址 | 内容 |
| --- | --- |
| `/media/library`、`/media/photos`、`/media/videos` | 个人媒体、图片、视频。可筛选私密和公开，使用缩略带和方向键切换 |
| `/media/tags`、`/media/tags?id=…` | 本人的标签目录、分类计数、封面和分页浏览 |
| `/media/upload` | 多选、拖入、暂停、继续、重选原件和移除未完成任务 |
| `/control/media/manage/uploads` | 全部上传。按文件名、昵称或邮箱搜索，可筛选类型、状态和可见性。详情仅对已公开文件显示可复制的外链 |
| `/control/media/manage/access` | 用户授权。按昵称、邮箱或是否开通筛选，变更前需确认 |

画布主图和列表首个封面优先加载。缩略带、标签和后台卡片复用同一封面组件，其他封面接近可视区域时才发请求。图片使用原图，展示为小图时仍需传输原始字节。视频封面使用 WebP 首帧，只有打开播放器才会请求 MP4 播放副本的元数据。服务端逐请求鉴权，HEAD 不读取文件正文。

## 接口

以下路径相对 `/-/media/`。除文件和分片外，均用 JSON POST，成功返回 `{ data }`，失败返回 `{ error }`。空输入发 `{}`。写请求沿用 `@9z/gateway-shared` 的 `allowsSameOriginRequest`。缺少 Origin 和 Fetch Metadata 时仍校验登录和权限，明确跨站的请求被拒绝。操作不接受客户端自报的操作者或等级。

| 操作 | 输入与结果 |
| --- | --- |
| `access` | 返回有权限的当前用户 ID 和等级。页面恢复焦点时核对身份 |
| `list`、`tags` | 列表可传 `kind`、`visibility`、`tagId` 和 `cursor`，返回 `items` 和 `nextCursor`，每次 10 项。标签返回本人目录 |
| `items/read`、`items/delete` | `id`。读详情或删除本人文件。删除返回 `cleaned` 指示磁盘是否完成清理 |
| `items/tags`、`items/visibility` | `id` 加 `names` 完整替换标签，或加布尔 `enabled` 切换公开状态。后者返回 `id` 和可空的 `shareId` |
| `items/conversion`、`items/retry`、`items/cancel` | `id`。读取转换状态或重试、取消本人视频的转换 |
| `uploads/create` | `expectedUserId, filename, mediaType, size, contentSha256`。核对当前账号后，复用本人任务或建立新任务。归属从会话取得 |
| `uploads/list`、`uploads/read`、`uploads/delete` | 列出本人最近 100 条上传中记录，或以 `id` 读取、清除一项。恢复以服务端已确认的字节偏移为准 |
| `uploads/chunk` | multipart POST，单个 `file` 和各一份 `id, offset, sha256`。摘要为本片的 SHA-256。落盘同步后才确认偏移 |
| `uploads/complete` | `id, sha256`。校验全文件大小及摘要，发布原件，返回媒体详情。已成功的任务可重复确认 |
| `manage/access`、`manage/uploads` | 可传 `page` 和 `keyword`。授权页可传布尔 `enabled`，上传页可传 `kind, visibility, status`。按页返回 `items, page, total` |
| `manage/recommend` | 超级管理员提交媒体 `id` 和布尔 `enabled`，返回 `{ id, recommended }`。私密或未就绪文件禁止开启，返回 409。只有超级管理员的 `items/read` 结果包含 `recommended` |
| `manage/save` | `userId, enabled`。超级管理员对指定普通成员或管理员单独授权或撤权 |
| `items/image`、`items/poster`、`items/stream`、`items/download` | GET 或 HEAD，查询 `id` 为媒体 ID。依次为受保护的图片原件、视频首帧、播放副本和原件附件 |
| `public` | GET 或 HEAD，查询 `id` 为随机外链标识。按当前账号状态、媒体权限和标识核对可见性，不要求访问者登录 |

`kind` 取 `image` 或 `video`，`visibility` 取 `private` 或 `public`。所有文件使用 `private, no-store`。视频播放支持单段 Range，成功为 200 或 206，超界返回 416 及总长度，多段或格式错误返回 400。私有文件在完成授权前不返回文件长度。其他状态包括参数错误 400、未登录 401、无权限 403、对象不存在或不属于本人 404、方法不匹配 405、状态或账号冲突 409、分片过大 413、依赖不可用 503。

## 首页精选

1. 文件所有者在预览下方的可见性菜单确认公开。公开只生成文件流链接，默认不推荐。
2. 超级管理员在「媒体 → 全部上传 → 上传详情」打开「推荐到首页」。仅公开图片和已有可用播放副本的公开视频可推荐。个人媒体页没有推荐操作。
3. 超级管理员在「编排」（`/control/overview`）添加「精选图片」或「精选视频」。画布和「首页预览」均可查看公开内容，保存后才更新首页。两个区块独立，首次发布不改动已有首页。
4. 在「设置 → 媒体 · 首页精选」分别设置数量和排序。`media.home` 的 `imageLimit`、`videoLimit` 可选 1 至 12，默认分别为 6 和 3。`imageOrder`、`videoOrder` 默认「最近推荐」，可选「最新上传」。服务收到配置后，下次渲染生效。

`media_items.recommended_at` 为空表示未推荐。重复开启保留原推荐时间。关闭推荐保留外链。改回私密、删除、撤权时，同一事务清空外链标识和推荐时间。重新公开不会恢复推荐。原有记录默认不推荐。

区块 ID 分别为 `featured-images` 和 `featured-videos`。内部 `navigation.home.preview` 和 `rsc.render` 复用公开选取逻辑。每次检查上传者账号、使用权限和文件可用性，按顺序补足可见内容。同一请求按上传者复用核验结果。只输出已有的 `/-/media/public?id=…`，不输出账号、原文件名、标签或站内媒体 ID。公开图片仍为原件，视频只提供播放副本。没有可展示内容时隐藏区块。

## 配置与运行

一键初始化时，`9z setup` 调用 `media-server setup --init`，已有 `media.config.yaml` 时直接跳过。

运行 `media-server setup` 或 `9z setup @9z/media-server` 编辑本机 `~/.registry/configs/media.config.yaml`。填写媒体服务所在机器的绝对路径。修改此项不会迁移文件或更新已有存储绑定，已绑定的库仍须使用原目录。

在 Ainess 配置中心提供站点 `typeorm.config.yaml` 和独立的 `media.config.yaml`。示例使用专用的私有目录。

```yaml
storageRoot: /srv/personal-website/media
```

- 使用 PostgreSQL。实体为 `media_items`、`media_uploads`、`media_tags`、`media_tag_assignments`、`media_grants` 和 `media_volume`。使用新站数据库和单写入实例。初次启动绑定数据库、实际目录和 `.storage-id`。同一库再次启动时核对标识并取得独占锁。请勿直接指向旧共享库或将目录挂载为静态资源。
- 依赖 Registry、配置中心、授权中心、用户中心以及 Gateway。媒体服务分别通过 `@9z/home-shared` 和 `@9z/admin-shared` 向 Home 和 Admin 发布首页链接和后台菜单。两次发布独立重试，停机时一起取消。媒体服务通过公开契约查身份和账号，不查询其他服务的数据表。Gateway 上传暂存目录独立，建议允许 8 MiB 分片及表单开销。
- 原件支持 JPEG、PNG、WebP、GIF、AVIF、MP4、MOV，单文件最大 1 TiB。Sharp 校验图片格式和尺寸，解码所有帧并保留原始字节。浏览器上传的分片从 8 MiB 开始，仅遇到 413 时减半，最小 64 KiB。活动任务按用户和全文件摘要去重，暂停后可重选相同文件恢复。复用前核对原件是否存在及大小是否一致。
- 新生成的 MP4 播放副本将索引置于文件开头。每秒 30 帧，关键帧间隔最多 60 帧，减少拖动进度时需要解码的帧数。已有播放副本继续使用，不批量重新转码。
- FFmpeg 从 PATH 获取。`libwebp` 用于首帧，`libx264` 和 `aac` 用于播放副本。缺少编码器时保留原件下载能力。每分钟及启动时恢复中断的转换，清理超过 10 分钟没有确认进度的任务和未完成的文件删除。停机时停止调度，取消转换，等待资源释放。
- 启动入口从 `~/.registry/.env` 读取 `REGISTRY_HOST` 和 `REGISTRY_PORT`，可指定 `--env-file`。`MICRO_HOST` 可选。运行以下命令前先启动基础服务。

```sh
pnpm build
pnpm --filter @9z/media-server start
```

## 验证与交付

为 `MEDIA_PG_TEST_URL` 指定允许建立临时 schema 的隔离 PostgreSQL。还需本机 `redis-server`、Google Chrome 和具备上述编码器的 FFmpeg。默认测试启动临时 Redis，也可用 `MEDIA_TEST_REDIS_NODES` 指定隔离的 Redis Cluster 节点数组。测试创建临时文件目录、Registry、配置中心及服务实例，结束后清理。

根目录运行 `pnpm test`。单独验证时先在根目录构建，再运行 `pnpm --filter @9z/media-server test`。`pnpm --filter @9z/media-server pack` 按本次 RSC 发布清单选择运行产物。部署时同时使用支持通用流的 Gateway 和共享协议。历史文件和归属另行安排，见[迁移记录](../../docs/media-migration.md)。
