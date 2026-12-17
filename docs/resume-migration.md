# 个人简历迁移方案与服务器迁库手册

目标是让现有用户在新站继续编辑自己的简历，让访客在原到期时间之前仍能用已有访问码阅读当时分享的内容、下载 PDF。旧分享不能因为迁库重新生效，也不能读到后来编辑的草稿。

| 要查的内容 | 章节 |
| --- | --- |
| 迁移范围、新旧入口 | [范围与依据](#1-范围与依据) · [页面与权限](#2-页面与权限) |
| 编辑器、JSON、六个主题、分享与 PDF | [编辑文档](#3-编辑文档) · [分享与下载](#4-分享与下载) |
| 业务操作、后台接入和数据结构 | [操作与接入](#5-操作与接入) · [数据库字典](#6-数据库字典) |
| 服务器执行、切换、风险和测试 | [服务器迁库](#7-服务器迁库) · [切换与回滚](#8-切换与回滚) · [验收清单](#9-验收清单) |

## 1 范围与依据

**旧站基线。** `www.zlooks.cn@5e27199`，旧服务 `cn.zlooks.resume.server`，页面插件 `resume`。共 3 个页面、8 个 JSON 业务操作、1 个按访问码下载 PDF 的二进制入口、6 个阅读主题、3 张 PostgreSQL 表和 20 个物理列。旧说明只列出编辑和分享，下载能力以实际注册的消息、渲染器和测试为准。

| 来源，均相对旧仓库 | 核对职责 |
| --- | --- |
| `packages/resume-server/hile-rsc.json`、`src/services/initial-renderer.ts`、`src/plugin/page.tsx` | 注册路由、导航、首次数据、各类错误、页面元信息 |
| `packages/resume-shared/src/document.ts`、`share-theme.ts`、`index.ts` | 草稿与公开文档、主题、访问码、请求与响应 |
| `packages/resume-server/src/plugin/` 下的 `editor*.ts(x)`、`sortable.tsx`、`markdown*.tsx`、`shares.tsx`、`share-management.tsx`、`share-view.tsx` | 编辑、排序、撤销、预览、分享管理与阅读 |
| `packages/resume-server/src/domain/public-document.ts`、`src/persistence/`、`src/models/` | 公开投影、版本与并发、快照、失效和删除 |
| `packages/resume-server/src/messages/api/`、`src/messages/pdf/[code].msg.ts`、`src/pdf/`、`src/presentation/resume-content.ts` | 请求来源、PDF 授权、字体与分页、内容展示 |
| `packages/resume-server/test/`、`packages/resume-shared/test/` | 编辑器与六主题、PDF、模型、无权访问、并发及 PostgreSQL 场景 |

**新站实现。** [简历服务](../packages/resume-server/README.md)以 `resume` 发布页面和公开 HOM。[Gateway](../packages/gateway-server/README.md) 负责 HTTP 和传输适配。业务校验、用户权限、存储、页面和 PDF 渲染由简历服务负责。部署配置及接口见第 5 节。

- 页面以 [HTML 设计稿](resume-design.html)为准。编辑、预览、分享管理和六个主题共用一份文档契约。通过 `@9z/ui-shared` 使用 Radix UI 与 New York 风格组件。设计稿的场景切换栏、样例用户和演示记录仅用于对照。
- 普通用户管理自己的草稿和分享。超级管理员从后台查看全部用户的草稿和历史分享，可确认删除整份简历。头像和 Markdown 图片沿用 URL。未接入图片上传、MCP、事件中心或 Sitemap。
- 简历数据直接读写 PostgreSQL。简历服务不接入 Redis 缓存，不存储 PDF。站点已有的会话和导航仍由各自服务管理。
- 第 7、8 节是生产搬运和回滚手册。部署简历服务不会搬运旧数据。实施前必须核对账号 UUID、备份和停写窗口。

## 2 页面与权限

### 2.1 新站入口

| 路径 | 使用者 | 行为 |
| --- | --- | --- |
| `/resume/edit` | 登录本人 | 取代旧编辑入口 `/resume`。无记录时展示空白文档，首次保存才建档。提供章节定位、原位编辑、侧栏编辑、显示设置、预览、保存、分享管理和永久删除 |
| `/resume/preview` | 登录本人 | 直达读取本人已保存版本，无记录时用空白模板，初始主题为 `navy`。编辑器内预览沿用内存中的未保存输入，返回时保留。预览不创建链接 |
| `/resume/view/{code}` | 持有效码的访客 | 保留原分享地址，免登录。只展示固定公开快照、对应主题和 PDF 下载控件。页面参数不能覆盖主题 |
| `/-/resume/pdf/{code}` | 持有效码的访客 | 通过 GET 独立校验、渲染和下载。旧分享网页会输出新的下载地址 |
| `/control/resume/manage/list` | 超级管理员 | “简历 → 列表”展示所有用户的简历，可查阅当前草稿、跳转关联分享或确认删除整份简历 |
| `/control/resume/manage/shares` | 超级管理员 | “简历 → 分享”展示所有用户的有效、过期和已撤销记录，可查阅分享时的公开快照。可带 `?resumeId={uuid}` 筛选一份简历 |

编辑和预览未登录时直接返回 302，进入站点登录流程并携带原站内返回地址。没有匿名编辑页或访问码输入框。首页通过 [Home](../packages/home-shared/README.md) 发布“简历”，顺序 220，直达 `/resume/edit`。裸路径 `/resume` 和旧服务 API 前缀没有额外别名。分享地址不得进入公开导航、搜索或站点地图。

### 2.2 请求和返回

1. 编辑和预览从本人 Web 会话取得身份。Controller 通过[授权中心](../packages/auth-center-server/README.md)的 `authorization.web` 调用 `identity`。Model 按该用户的 UUID 查询，客户端不得指定所有者。内部调用同样检查身份。
2. 访客分享与 PDF 按码查找当前有效授权，不依赖用户资料服务。用户服务不可用时仍应能打开有效分享。不能把匿名读分享扩展到匿名读草稿。
3. 首屏服务端提供数据，客户端挂载不重复初始化。编辑、预览工具栏和管理表单在交互就绪后开放。会话过期时，页面收到 401 后重新进入本站登录流程，保留未保存修改的离页提醒。服务不可用时提供重试，分享失效时只提示联系所有者。
4. 严格区分“本人没有简历”“无权读取”“服务异常”。读取失败不能进入空白新建并覆盖已有记录。跨账号切换后清除旧用户界面状态，取消卸载页面的读写。
5. 前台标题为“个人简历”，页面声明禁用索引和发送来源地址。避免把访问码、备注、姓名或草稿写入公开标题、预取缓存和日志。分享链接本身包含凭证，禁止复制到测试材料或运行报告。

## 3 编辑文档

### 3.1 可直接验收的编辑流程

1. 在纸面点击姓名与职业标题原位编辑，单行文本失焦后提交到本地草稿并收起。多段简介保留换行，明确完成或取消，切换字段不能丢失编辑中的简介。桌面章节目录和窄屏选择器可定位至当前章节。打开对应侧边面板只编辑当前条目，保留它在章节内的序号和已提交到本地的变化。
2. 生日使用共享 Calendar，参加工作时间、工作／项目／教育经历的起止月份、补充信息日期使用月份面板。弹层和选择器用 Radix Popover、Select，提供年份切换、清空、今天或本月，按 Esc 取消。取本地日历上的年、月、日，按 `YYYY-MM-DD` 或 `YYYY-MM` 保存，不经过 UTC 转换。勾选“至今”时清空并禁用结束月。
3. 工作、项目、教育、技能和补充信息可重复添加。新建时校验条目名称及字段，确认后插到本节顶部，清空新增表单便于继续。条目标题分别取公司、项目名、学校、技能名、补充标题。
4. 章节和同节内条目都可排序。以稳定 ID 定位，找不到拖动目标或位置不变时不改内容。章节可见性跟随章节移动，排序不依赖显示设置中的勾选顺序。阅读者看不到拖动手柄。
5. 确认删除条目后，通过同一条提示提供 10 秒撤销入口。保存草稿不提前结束撤销期。撤销只恢复对应条目及位置，后续新增、调整、其他章节编辑仍在。保存后撤销会产生新的未保存修改。连续删除会更新同一条提示。整份简历的永久删除不支持撤销。
6. 区分正在编辑文字、未保存、已保存版本、尚未保存和版本冲突。完成原位编辑和排序后才允许保存、预览、分享。提交中防重，未保存时保留离页提示。覆盖本地输入前经用户确认。
7. Markdown 编辑和预览切换保留原文、选择范围和撤销历史。阅读时支持 GFM、标题、引用、行内与块代码、列表、任务项、表格、图片及外链，跳过原始 HTML。无效图片地址保留说明文字，危险链接保留文字并取消跳转。代码和表格在窄屏可横向滚动。

### 3.2 草稿 JSON 与限制

`draft_document` 为完整对象，字段名、嵌套层级和数组顺序均参与迁移。短文本先去首尾空白、做 NFKC，再按 Unicode 码点计数。Markdown 保留作者的空白，不允许空字符。旧草稿校验以解析后 JSON 的 UTF-8 长度为准，整份最多 **262,144 字节**。不能用数据库 JSONB 物理占用字节数替代。

| 路径 | 类型、长度与空值 | 用途 |
| --- | --- | --- |
| `basics.name`、`basics.title` | 文本，各 160 | 草稿可空，创建分享前两者均须非空 |
| `basics.avatarUrl`、`basics.homepage` | 空字符串或 HTTP(S)，最长 2048 | 头像、个人网站。无头像时显示首字符或占位 |
| `basics.city` | 文本 100 | 所在地 |
| `basics.birthDate` | 空串或 ISO 日期，缺省为空串 | 生日，旧记录允许缺省 |
| `basics.workStartMonth` | 空串或 `YYYY-MM`，缺省为空串 | 参加工作月份 |
| `basics.email`、`basics.phone`、`basics.wechat` | 合法邮箱或空串，邮箱最多 320，电话 80，微信 100 | 三个独立的公开开关 |
| `summary` | Markdown 4000 | 个人简介 |
| `jobPreference` | `role` 160、`cities` 300、`workMode`、`availability` 160、`salary` 160 | 模式为 `unspecified`、`onsite`、`remote`、`hybrid`。无模式时不填造工作方式 |
| `workExperiences[]` | `id`、`company` 200、`position` 160、起止字段、`description` Markdown 10000 | 工作经历 |
| `projects[]` | `id`、`name` 200、`role` 200、起止字段、`description` 10000、`contributions` 10000、`outcome` 5000、`url` | 项目描述、个人贡献、成果均保留 Markdown |
| `educations[]` | `id`、`school` 200、`major` 160、`degree` 80、起止字段 | 教育经历 |
| `skills[]` | `id`、`name` 100、`category` 100、`level` 80 | 可选项为空时不出现多余分隔符 |
| `supplements[]` | `id`、`title` 200、`description` Markdown 5000、`date` 月份、`url` | 补充事项与外链 |
| `display` | `email` 默认真，`phone`、`wechat` 默认假。`sections` 为 7 个 `{key,visible}` | 顺序即章节顺序，初始均可见，同一节不能重复或遗漏 |

- 章节键依次为 `summary`、`jobPreference`、`workExperiences`、`projects`、`educations`、`skills`、`supplements`。该顺序是初始值，迁库保留用户实际排序。
- 5 种重复条目各自使用 UUID，同一数组内不重复。技能最多 100 条，其他每节最多 50 条。`url` 沿用空串或 HTTP(S) 地址限制。
- 起止字段为 `startMonth`、`endMonth`、`current`。月份允许空串或 01 至 12 月份格式。两者都有值时结束不早于开始。`current=true` 时结束月必须为空。
- 新增条目表单要求填写对应名称。旧存储契约允许草稿保留空条目，不能把表单限制扩大到所有草稿的保存或迁库。公开投影前先校验草稿。迁库时不重新规范化历史 JSON，不把旧记录中缺失的可选键批量写成空值。

### 3.3 保存与冲突

| 场景 | 后端行为 | 界面要求 |
| --- | --- | --- |
| 首次保存 | 期望版本 0，新 UUID，版本 1，所有者唯一 | 两个页面并发首存只能创建一份，另一个报告冲突 |
| 正常保存 | 事务锁定本人记录，核验 `expectedRevision`，内容发生变化则加 1，创建时间不变 | 用返回的标准化草稿和版本更新本地 |
| 无变化保存 | 校验版本后比较完整文档，相同则复用原记录 | 不人为增加版本、修改更新时间或产生分享快照 |
| 版本不符 | 保存、删除、创建分享均拒绝陈旧版本 | 保留本地输入，确认“读取最新版本”才替换，取消仍能复制或整理原内容 |
| 永久删除 | 校验本人及版本，物理删除简历，级联删除该简历全部快照和访问授权 | 二次确认并说明影响。旧链接与 PDF 同时不可用，已下载文件无法撤回 |

## 4 分享与下载

### 4.1 从预览到出码

1. 本人可选主题预览未保存文档，取消选择不改变正在使用的主题。预览不写库。分享时缺姓名或职业标题则定位到基本信息。有改动时先保存，再使用服务端返回版本。保存失败不得继续创建。
2. 创建表单显示保存版本、主题、有效期和对访客隐藏的备注。从预览进入时沿用所选主题。有效期可选 1、7、30 天，原界面初始 7 天。备注去首尾空白，最长 120，不含空字符。创建前可预览公开版。提交中锁定选项，失败保留输入。
3. 在事务中锁定本人简历并复核期望版本。按 `(resume_id,source_revision)` 查找快照，同版本共用一份。没有快照时才生成公开投影。每次新分享独立生成链接，主题、备注和失效时间属于分享记录。
4. 服务端用 32 个随机字节生成无填充 base64url 访问码，格式 `^[A-Za-z0-9_-]{43}$`。只保存对访问码字符串计算的 SHA-256 摘要。创建结果只返回 `share` 和 `code`，浏览器使用当前站点 origin 和 `/resume/view/{code}` 拼出完整网址。明文只在创建成功时展示一次，历史列表没有找回功能。
5. 过期时刻等于服务端创建时刻加指定天数乘 86,400,000 毫秒。有效条件为未撤销且 `expires_at > now`，读取后再次检查时间。恰好到期即不能查看。已撤销优先显示撤销状态，失效不自动删快照。
6. 管理列表按 `created_at DESC, id DESC`，每页 20 条。显示备注、源版本、主题、北京时间、状态及总数。只有一页时不展示多余翻页控件。初次读取不闪空态，失败可重试，关闭后不采用迟到结果。
7. 只有活动分享显示单条撤销。先核对所属，二次确认后设置撤销时间，重复撤销不重写原时间。全部撤销覆盖所有页未撤销记录，包含已过期记录。当前页没有有效分享也不能据此判断其他页为空。成功重读当前页。
8. 创建成功后可复制完整链接并在新窗口打开。浏览器拒绝写剪贴板时允许手动选中复制，不能因此再次请求创建。关闭结果前明确告知明文无法找回。

### 4.2 公共投影与主题

- `public_document` 不含 `display`。邮箱、电话和微信仅在各自开关打开且值非空时出现，关闭后键也应缺失。其他基本信息按旧规则保留，包括生日和参加工作月份。实际分享内容应能在公开预览中看清。
- `sectionOrder` 只保留可见章节键并保持原顺序。隐藏章节的内容替换为该节的空模板。重复条目忽略 `id` 和 `current` 后无任何实值时剔除。展示再排除空节。禁用技能时，任何主题侧栏或页头均不得暴露技能。
- 后续编辑不会改变原快照。修改显示设置后，已有链接仍使用当时的内容。需收回旧内容时必须撤销旧链接。不得用新草稿覆盖快照、重算历史可见性或按当前账号实时填充联系方式。

| 链接主题 | 名称与布局 | 回归重点 |
| --- | --- | --- |
| `paper` | 纸白，经典文档 | 暖白纸面、标题层级和长正文 |
| `navy` | 深蓝，商务双栏 | 默认主题，侧栏资料和正文在小屏可读 |
| `sage` | 松绿，横向名片和开放分栏 | 关于我、职业经历、代表项目与原章节对应 |
| `graphite` | 石墨，暗色索引 | 暗色阅读与章节编号 |
| `terracotta` | 陶土，作品集 | 项目展签及长项目内容 |
| `swiss` | 赤线，瑞士网格 | 大标题、网格、编号超过 9 后仍正确 |

旧记录缺省主题使用 `navy`。同一快照允许六种主题并存。保留各布局区域内的作者排序，主题锁定到分享记录，访客不可传参换主题。分享时间统一按 `Asia/Shanghai` 显示，服务端和浏览器一致。

### 4.3 PDF 的独立交付要求

- GET 下载只接收有效码，不接受附加查询。每次重新验证分享。返回 `application/pdf`、准确长度、附件文件名和 `private, no-store`。失效、撤销和不存在统一表现为不可用，不暴露内部原因。
- 有效分享的首屏 HTML 就要有原生下载链接。本人未出码的预览不显示下载，下载无需调用浏览器打印。使用固定 A4 文档模板，读取 `public_document` 与章节顺序。网页六主题不要求生成六套 PDF。
- 随包提供 `NotoSansSC-Regular.otf`、`NotoSansSC-Bold.otf`。核对中文常规和粗体字体及必要许可随服务安装包可用。页脚显示页码和总页数，标题下方空间不足时避免只留标题在页尾。
- Markdown 包括列表、引用、表格、代码、脚注和文本样式。允许 HTTP、HTTPS、mailto 链接。图片使用说明或安全链接，不让生成进程访问任意远程或本地资源。只加载指定字体。
- 附件回退名为 `resume.pdf`。UTF-8 文件名使用清理过控制符和非法字符的姓名，最多取 80 个码点，再加“-简历.pdf”。无姓名时用“个人”。访问码和备注不进入文件名、正文或 PDF 元数据。
- 文件上限 32 MiB。生成后再次验证分享状态，失败或已失效时返回错误。传输协议见第 5.3 节。

## 5 操作与接入

### 5.1 前台 JSON 接口

前台与后台的 JSON 接口统一使用 `POST /-/resume/{操作}`，请求类型为 `application/json`，参数只放在请求体中。包括匿名 `public/read` 在内，所有 JSON 接口都使用 [Gateway 共享的同源检查](../packages/gateway-shared/README.md) `allowsSameOriginRequest`，无需为简历服务单独配置域名。网页直达和 PDF 下载不经过这项检查。

请求带有来源信息时，必须有唯一的 `Sec-Fetch-Site: same-origin`。如同时提供 `Origin`，它也必须唯一且为规范的来源地址。跨站请求和只带 `Origin` 的请求返回 403/87006。两个请求头都省略时通过来源检查，仍按接口校验会话、权限和 `If-Match`。

| 相对操作 | 输入 | 返回及副作用 |
| --- | --- | --- |
| `workspace/read` | 空对象 | 本人记录或 `resume=null`，不主动建档 |
| `draft/save` | `expectedRevision, document` | 完整记录及新版本，或冲突 |
| `draft/delete` | `expectedRevision` | 确认完成，级联删除 |
| `shares/create` | `expectedRevision, days, note, theme` | `share` 和仅此次可见的 `code`，主题省略用深蓝 |
| `shares/list` | `page` 1 至 1,000,000 | `items, page, total`，无简历返回空集 |
| `shares/revoke` | `id` 为分享 UUID | 仅处理本人链接，返回完成 |
| `shares/revoke-all` | 空对象 | 本人全部未撤销链接失效 |
| `public/read` | `code` | 只返回 `document, theme, expiresAt` |

业务成功返回 `{ code: 0, data }`，失败返回 `{ code, error }`。错误对应未登录 401/87001、版本冲突 409/87002、无效输入 400/87003、缺失 404/87004、不可用 503/87005、来源拒绝 403/87006、无管理权限 403/87007。区分 401 与 503，避免把临时故障显示为“请登录”。写响应丢失时先重读。创建分享无法从列表找回码，不能静默重发生成多个链接。

- JSON 请求的路径参数和查询均为空，操作参数放在严格校验的请求体中。`expectedRevision` 为非负整数。`note` 必须提供，未填写传空字符串，`theme` 可以省略。`public/read` 的非法码格式属于输入校验问题，页面直达的非法码返回 404，不能把两者混用。
- 本人记录为 `id, revision, document, createdAt, updatedAt`，分享记录为 `id, revision, note, theme, createdAt, expiresAt, revokedAt, status`。其中分享的 `revision` 取自快照的 `source_revision`。删除与撤销成功结果为 `{ done: true }`。JSON 操作响应带 `private, no-store`，不得返回 `owner_user_id`、`code_hash` 或完整数据库行。

#### 编辑器的 If-Match 条件

编辑和预览首屏提供当前账号的 `workspaceKey`，取已验证用户 UUID 的 SHA-256 摘要并用 base64url 编码。编辑器调用上述七个本人接口时发送单个 `If-Match: "<workspaceKey>:<resumeId>"`。未建档时也要发送请求头，冒号右侧留空。保存和重新读取成功后使用返回的简历 ID，永久删除后恢复为空。

`draft/save`、`draft/delete`、`shares/create`、`shares/revoke` 和 `shares/revoke-all` 必须携带该条件。已登录的有效写请求缺少条件时，在开启写事务前返回 412/87002。本人读取 `workspace/read` 和 `shares/list` 可以省略请求头，提供时校验。公开分享、下载和后台不使用这个条件。

服务端始终从会话取身份，先比较账号摘要，写入时在事务内锁定本人记录再比较 ID。旧标签页遇到账号切换或原简历被删除、重建时，拒绝操作并返回 412/87002，编辑器清空旧界面并重新载入当前页面。不会重放请求。两页并发首次保存和同一简历的版本冲突仍返回 409/87002，保留本地编辑，确认后才能读取最新版本。请求头只用于检测页面是否过时，不能用于指定操作对象。

### 5.2 后台管理

Admin 校验会话、管理身份和已发布的导航路径。简历服务再次检查当前超级管理员、请求路径和导航，借助 [ControlShell](../packages/admin-server/README.md) 渲染自己的 Flight。直接访问 `/resume/manage/list` 或 `/resume/manage/shares` 无法绕过控制台。每次管理 API 调用重新核验会话及超级管理员身份，Model 执行管理权限检查。普通用户即使知道记录 ID 也不能调用管理操作。

| 相对操作 | 输入 | 结果 |
| --- | --- | --- |
| `manage/list` | `page`，可选 `keyword, order, hasShares` | 按更新时间、ID 排序。返回账号、简历摘要、版本、分享总数和时间 |
| `manage/read` | `id` 为简历 UUID | 摘要和当前草稿，含私人字段，仅供查阅 |
| `manage/delete` | `id, expectedRevision` | 按版本锁定并删除，级联删除快照和分享。返回 `{ done: true }`，过期版本返回 409 |
| `manage/shares/list` | `page`，可选 `keyword, order, resumeId, status, theme` | 按分享创建时间、ID 排序。返回所属简历摘要、账号、备注、主题、快照版本、时间和状态 |
| `manage/shares/read` | `id` 为分享 UUID | 分享详情和历史公开快照，已失效的也可查阅，不恢复访问权限 |

两个列表每页 10 条，返回 `{ items, page, total }`。页码从 1 开始。排序可选 `asc` 或 `desc`，默认降序。分享状态可选 `active`、`expired`、`revoked`。关键词最多 160 字符，按姓名、职业标题、城市、账号搜索，分享页还匹配备注。账号匹配和当页邮箱通过[用户中心内部接口](../packages/user-center-shared/README.md)查询，先筛选再分页。后台不提供代编辑、代分享、撤销单条分享或查看明文码。

### 5.3 路由与传输

- 编辑和预览使用具名页面。分享页由 `resume` 的页面作用域精确匹配 `view/{code}`。服务端直接读取 Model 并生成 Flight。公开分享、公开 JSON 和 PDF 都只读有效分享关联的快照，无需向用户中心查询。
- 草稿保存采用 `POST /-/resume/draft/save`。浏览器一次发送 JSON，原始请求体最多 512 KiB，超过时 Gateway 返回 413。规范化后的 `document` 最多 262,144 个 UTF-8 字节，超出时返回 400。只有显式声明 `RpcMode.Bidi` 和 `maxJsonBytes` 的 HOM 启用双向分帧。请求首帧传元信息，后续帧传 JSON 字节。接收方复核累计长度，合并后解析，再由业务层校验和提交。响应分帧返回完整记录。普通 HOM 保持原有限制。
- 本人工作区、分享列表、公开读取及管理详情等大响应使用 `RpcMode.ServerStream` 分帧，Gateway 还原普通 JSON 响应。所有 JSON 业务响应及下载使用 `private, no-store`。客户端取消时传播中止信号。写入中断后须先重读确认，不能自动重发。
- PDF 由分享页原生链接发起 `GET /-/resume/pdf/{code}`，不带查询。只有显式发布 `binary: true, pathParam: true` 的服务端流接收单个尾段。Gateway 按公开的 `pdf` 方法转发，访问码留在请求路径。成功首帧包含类型、长度和文件名，随后按 RPC 载荷上限传原始字节。Gateway 校验长度，设置 `Content-Type`、`Content-Length`、`Content-Disposition` 并流式转发。生成失败时首帧为 HOM 错误，传输中断时关闭流。没有 Base64、临时下载地址或上传文件。
- [Gateway 协议](../packages/gateway-shared/README.md)和 [Gateway HTTP 适配](../packages/gateway-server/README.md)维护通用传输能力。部署时先更新 Gateway 与用户中心，再启动简历服务。

## 6 数据库字典

[新站实体](../packages/resume-server/src/entities/resume.ts)沿用旧站定义。所有 UUID 和时间从原库保留，`—` 表示实体未声明默认。草稿版本由保存逻辑负责。旧库有 3 个主键、2 个单列唯一约束、2 个联合唯一约束、2 个普通索引、2 个级联外键。无用户表跨域外键。

### 6.1 `resumes`（6 列）

| 物理列 | 旧实体属性 | 类型 | 可空 | 实体默认或生成 | 约束与含义 |
| --- | --- | --- | --- | --- | --- |
| `id` | `id` | `uuid` | 否 | — | 主键，原记录 UUID |
| `owner_user_id` | `ownerUserId` | `uuid` | 否 | — | 唯一，已验证的站点账号，一人至多一份 |
| `draft_document` | `draftDocument` | `jsonb` | 否 | — | 私有草稿，含展示设置和未公开字段 |
| `draft_revision` | `draftRevision` | `integer` | 否 | — | 正整数，首次保存为 1 |
| `created_at` | `createdAt` | `timestamptz` | 否 | — | 原始创建时刻 |
| `updated_at` | `updatedAt` | `timestamptz` | 否 | — | 上一次更新时刻 |

### 6.2 `resume_snapshots`（5 列）

| 物理列 | 旧实体属性 | 类型 | 可空 | 实体默认或生成 | 约束与含义 |
| --- | --- | --- | --- | --- | --- |
| `id` | `id` | `uuid` | 否 | — | 主键，原记录 UUID |
| `resume_id` | `resumeId` | `uuid` | 否 | — | 所属简历 |
| `source_revision` | `sourceRevision` | `integer` | 否 | — | 生成快照的草稿版本 |
| `public_document` | `publicDocument` | `jsonb` | 否 | — | 当时已裁剪的完整公开文档 |
| `created_at` | `createdAt` | `timestamptz` | 否 | — | 原始创建时刻 |

- 联合唯一 `(resume_id, source_revision)`。
- 联合唯一 `(resume_id, id)`。
- 外键 `(resume_id)` → `resumes(id)`，删除规则 `CASCADE`。

### 6.3 `resume_shares`（9 列）

| 物理列 | 旧实体属性 | 类型 | 可空 | 实体默认或生成 | 约束与含义 |
| --- | --- | --- | --- | --- | --- |
| `id` | `id` | `uuid` | 否 | — | 主键，原记录 UUID |
| `resume_id` | `resumeId` | `uuid` | 否 | — | 所属简历 |
| `snapshot_id` | `snapshotId` | `uuid` | 否 | — | 绑定的固定快照 |
| `code_hash` | `codeHash` | `varchar(64)` | 否 | — | 唯一，访问码的 SHA-256 摘要，禁止存明文 |
| `note` | `note` | `varchar(120)` | 否 | — | 分享人自用备注，允许空字符串 |
| `theme` | `theme` | `varchar(24)` | 否 | `navy` | 每个链接独立选择的样式 |
| `created_at` | `createdAt` | `timestamptz` | 否 | — | 原始创建时刻 |
| `expires_at` | `expiresAt` | `timestamptz` | 否 | — | 原截止时刻，不能从导入时间重算 |
| `revoked_at` | `revokedAt` | `timestamptz` | 是 | — | 原撤销时刻，空表示未撤销 |

- 普通索引 `(resume_id, created_at, id)`。
- 普通索引 `(resume_id, snapshot_id)`。
- 外键 `(resume_id, snapshot_id)` → `resume_snapshots(resume_id, id)`，删除规则 `CASCADE`。

## 7 服务器迁库

**迁入所有简历、快照和历史授权。** 包括无活动链接的简历、同版本多主题分享、过期、已撤销和尚未到期的记录。不得只搬有效链接，不能再次散列 `code_hash`。PDF 是按需生成的响应，不存在需要逐份迁移的 PDF 表或附件目录。

### 7.1 现场确认与备份

后续由 Codex 在用户指定的服务器逐步操作，使用现有 PostgreSQL 客户端。没有自动搬库程序，不在服务启动时连接旧库。以下为现场核对片段，`public` 仅为示例 schema。连接目标、账号、窗口和路径以现场为准。任何一步不符都先停止，不自动补造、丢弃或覆盖数据。

1. 在源、演练、正式目标三个环境分别用 `\conninfo` 确认数据库和角色，再核对应用实际使用的 schema、部署版本、PostgreSQL 版本、读写角色、编码、时区、排序规则和可用空间。源端用能完整读取指定表的只读权限。
2. 使用 `\d+` 和 `information_schema.columns` 逐列对实际表，核对索引、唯一约束、外键、触发器和是否有行级可见性限制。禁止将新服务连接旧库运行自动同步。目标按核准实体建表，先确认业务表为空，非空时先查来源和冲突。
3. 演练时在受限目录用同一次 `pg_dump` 自定义归档点名 3 张简历表。检查 `pg_restore --list` 并在隔离空库实际恢复，核对行数和样本。演练记录导出、传输、导入、校验及恢复耗时。不能把旧站整库回灌到共享目标。
4. 正式窗口停止旧站所有保存、创建分享、撤销、删除入口和旁路写入，排空事务。新站保持隔离。停写后再备份源数据和目标初始状态。切换期间避免两套服务对同一访问码给出不同撤销状态。若旧站恢复过写入，正式切换重新取快照。

### 7.2 正式搬运顺序

先确认第 7.3 节的账号映射和源列是否需要转换。两端 `psql` 会话分别启用 `\set ON_ERROR_STOP on` 并确认连接。源端在同一会话中开启 `BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY`，逐表取精确行数、下节汇总和有序结果。目标端在传输校验通过后以 `BEGIN READ WRITE` 开启一个事务。两个会话都在各自事务内执行下列设置。换连接或提交后须重新设置，尤其注意相同时间点在不同时区的文本表示不同。

```sql
SET LOCAL TIME ZONE 'UTC';
SET LOCAL DateStyle TO 'ISO, YMD';
SET LOCAL client_encoding TO 'UTF8';
SET LOCAL bytea_output TO 'hex';
SELECT current_database(), current_schema(), current_user,
       current_setting('transaction_read_only'), current_setting('TimeZone');
```

| 次序 | 表 | 明确列序 | 比对排序 |
| ---: | --- | --- | --- |
| 1 | `resumes` | `id, owner_user_id, draft_document, draft_revision, created_at, updated_at` | `id` |
| 2 | `resume_snapshots` | `id, resume_id, source_revision, public_document, created_at` | `id` |
| 3 | `resume_shares` | `id, resume_id, snapshot_id, code_hash, note, theme, created_at, expires_at, revoked_at` | `id` |

- 逐表用 `psql` 的 `\copy (SELECT 明确列 FROM 已核实的表 ORDER BY 排序键) TO '受限文件' WITH (FORMAT text)` 导出。采用上表完整列序，保持 NULL、空文本、转义、换行与时间精度。每表检查 `COPY n`，全部完成后提交源只读事务。中途断开就重取全套一致快照。
- 在两端核对每份文件的字节数和 SHA-256。跨机使用受保护通道。仅当账号 UUID 不变、字段兼容且全批归属已核实时，才在目标按依赖顺序逐表 `\copy 表 (明确列) FROM '受限文件' WITH (FORMAT text)`。需转换时先进入隔离临时表。不得绕过外键、吞掉冲突或用业务接口逐行重建。
- 在目标同一事务执行汇总并重新导出到另一目录。按相同列和排序比较全部行，对获准转换单独保留源值与期望值的受限对照。对差异按完整主键定位源有目标无、目标多出和同键异值。无未解释差异才 `COMMIT`。错误时 `ROLLBACK`，提交响应丢失先新开会话读回实际结果。
- 迁库记录保留时间、版本、脱敏行数、异常类别、校验结论、回退点和当前唯一写入端。中间文件和备份按服务器数据保留要求处置。文档、代码、常规日志中不放访问凭证、原始记录或连接串。

### 7.3 本人归属、JSON 和时间核验

1. `owner_user_id` 没有数据库外键。旧、新用户 UUID 必须指向同一人。先用经核实的用户对应关系检查未映射、一对多、多对一与目标已有简历冲突。不能按姓名、简历邮箱猜测。无法确定时将整份简历及其快照和分享一起隔离，未核准不改写。
2. 核对所有草稿均为合法文档，七节无漏项，重复条目 ID、项目贡献与成果、顺序、可见开关、空字符串及多行文本一致。老文档缺省日期按旧读取规则处理，不重写历史 JSON。不能以现有草稿重建旧公开快照。
3. 快照版本为正，不能高于所属草稿。快照键对正确，分享同时匹配简历和快照。旧版若确实缺 `theme`，按旧兼容行为对缺省者采用 `navy`，保留已有合法主题。未知主题单独报告，不能整列覆盖。源表缺列或账号 UUID 变更时，先按实际旧列导入隔离临时表，再按经确认的列和用户对应关系写入新表。此时不能照抄第 7.2 节整表直入的步骤。
4. 以下核对只输出统计。两端换成同一个现场参考时刻，不能用各自运行时的当前时间做差异判断。旧结构缺主题列时，在核准转换后的隔离数据上执行主题相关查询。JSON 结构统计只能识别部分异常，还要按 `resumeDocumentSchema` 和 `resumePublicDocumentSchema` 分别核对草稿与快照。

```sql
SELECT count(*) AS resumes, count(DISTINCT owner_user_id) AS owners,
       count(*) FILTER (WHERE draft_revision < 1) AS bad_revision,
       count(*) FILTER (WHERE jsonb_typeof(draft_document) IS DISTINCT FROM 'object'
                         OR jsonb_typeof(draft_document->'display'->'sections') IS DISTINCT FROM 'array'
                         OR jsonb_typeof(draft_document->'basics') IS DISTINCT FROM 'object') AS bad_shape
FROM public.resumes;

SELECT count(*) AS snapshots,
       count(*) FILTER (WHERE r.id IS NULL OR s.source_revision < 1
                         OR s.source_revision > r.draft_revision) AS invalid_parent_or_revision,
       count(*) FILTER (WHERE s.public_document ? 'display') AS leaked_display_settings,
       count(*) FILTER (WHERE jsonb_typeof(s.public_document->'sectionOrder') IS DISTINCT FROM 'array'
                         OR jsonb_typeof(s.public_document->'basics') IS DISTINCT FROM 'object') AS bad_shape
FROM public.resume_snapshots s LEFT JOIN public.resumes r ON r.id = s.resume_id;

SELECT count(*) AS shares,
       count(*) FILTER (WHERE s.id IS NULL) AS bad_pairs,
       count(*) FILTER (WHERE h.code_hash !~ '^[0-9a-f]{64}$') AS invalid_digest,
       count(*) FILTER (WHERE h.theme NOT IN ('paper','navy','sage','graphite','terracotta','swiss')) AS unknown_theme,
       count(*) FILTER (WHERE h.expires_at - h.created_at NOT IN
                         (interval '1 day', interval '7 days', interval '30 days')) AS unexpected_duration
FROM public.resume_shares h LEFT JOIN public.resume_snapshots s
  ON (h.resume_id,h.snapshot_id) = (s.resume_id,s.id);

SELECT theme, CASE WHEN revoked_at IS NOT NULL THEN 'revoked'
                   WHEN expires_at <= TIMESTAMPTZ '2026-12-14 00:00:00+00' THEN 'expired'
                   ELSE 'active' END AS status_at_cutover, count(*)
FROM public.resume_shares GROUP BY 1, 2 ORDER BY 1, 2;
```

5. 以同一时刻检查总数、不同用户数、每份简历分享数、不同快照数、六种主题与三种状态分布。首项人数等于简历数。异常列事前查明，不能因两端相同就认为错配可放行。
6. 摘要无法还原原码。若有获准使用的现成测试链接，分别检查网页与 PDF。没有明文样本时报告“旧码端到端未验证”，在隔离环境另建合成样本验证逻辑，不能改写老链接来补测试。

## 8 切换与回滚

| 阶段 | 操作 | 放行条件 |
| --- | --- | --- |
| 切换之前 | 提交后在隔离入口核对草稿、主题、有效及失效分享。分别检查本服务 RSC 产物与服务端 PDF 字体打包、旧链接、登录返回和 PDF 传输 | 3 表 20 列按核准映射对账，用户、快照、链接无错配。访问者不会收到草稿、展示设置或关闭的联系方式 |
| 切换 | 按部署现有机制仅切简历服务，复核导航路径及产物版本。记录首次允许写入时刻 | 旧实例不能再写，分享读取与撤销使用相同权威库，缓存不会延长有效期 |
| 尚未新增写入 | 导入失败先回滚事务。已提交则先隔离目标，确认无新修改后恢复旧库和旧入口 | 旧实例可用，重新检查时间自然流逝导致的正常过期 |
| 已经新增写入 | 冻结双方，保留基线和两端新快照，先查新增版本、授权、撤销、物理删除，再确定兼容版本回退或逐项恢复 | 不得直接启用包含已撤销链接或已删除简历的旧库。无法确认安全的链接保持关闭，先解决差异 |
| 收尾 | 记录真实窗口、未验证旧链、账号差异、PDF 可用性和异常。保留受控回退副本 | 旧站无继续写入，敏感材料未进入日志、仓库和公开目录 |

## 9 验收清单

先验证数据规则，再验证实际页面、下载和后台。新行为采用失败用例先行。根目录 `pnpm test` 后核对真实 PostgreSQL 并发、实际 Gateway 和浏览器。以下为验收场景，生产切换另按第 7、8 节执行。

| 编号 | 操作 | 必须观察到 |
| --- | --- | --- |
| R01 | 匿名进入编辑和预览、登录返回、错误分享码 | 两页跳转登录，空文档不写库，无效链接返回 404 |
| R02 | 甲乙互换记录 ID、伪造所有者、超级管理员访问他人草稿 | 前台只能访问本人。超级管理员仅通过后台查阅全站数据，删除校验版本 |
| R03 | 首次保存并发、跨页编辑、无改动保存 | 一人一份、冲突不丢输入、无改动不增版 |
| R04 | 原位编辑后预览、切换主题再取消、返回编辑 | 未保存输入、当前主题和选择状态保留，未生成分享 |
| R05 | 章节隐藏再拖动、连续新增、提示有效期内撤销最近一次删除 | 顺序、可见性和条目 ID 正确，不覆盖后来修改 |
| R06 | 最大条目数、Unicode、NUL、倒序月份、至今和结束冲突 | 边界校验正确，失败不提交 |
| R07 | 接近 262,144 字节草稿保存与完整回填 | 两个传输方向均无截断，超限可解释 |
| R08 | 关闭联系方式、隐藏技能、空条目，通过网页和 PDF 阅读 | 公开 JSON、Flight、HTML、PDF 均不含隐藏原文 |
| R09 | 同一版本创建六个主题，再修改草稿 | 一份快照、六条独立授权，旧内容不变，URL 不能改主题 |
| R10 | 无姓名、旧版本、创建中断、重复点击 | 不用错误版本出码，不自动重复创建，旧列表不返回明文 |
| R11 | 第 21 条、翻页、列表失败、单撤和跨页全撤 | 分页、忙碌和重试正确。只撤本人，其他链接按规则保留 |
| R12 | 到期前、恰到期、已撤销、删除后再访问网页和 PDF | 两入口同步失效，失效原因不泄露 |
| R13 | 中文长文、表格、代码、外链、异常文件名、PDF 取消 | 字体和页码正常，文件名安全，取消后不继续传输 |
| R14 | 用户服务异常、数据库异常、服务重启、旧构建资源 | 公共有效分享不依赖用户服务。失败不冒充空记录或允许写入 |
| R15 | 演练同一用户多份冲突、历史链接、版本错配、切换后撤销再回退 | 能检测差异，无跨用户泄露、无失效授权复活 |
| R16 | 后台跨账号筛选、查阅历史快照、版本冲突、确认删除 | 结果按 10 条分页，失效记录可查，删除后所有关联授权均失效 |
| R17 | 本人首次保存、更新、删除、创建分享、单撤和全撤省略 `If-Match` | 全部返回 412/87002，不建档、不改版本或分享状态。本人读取仍可用 |
| R18 | 分别从 `localhost` 和 `127.0.0.1` 打开列表并查阅详情，另测跨站查询和保存 | 两个地址各自的同源请求均能查阅详情。跨站请求返回 403/87006，草稿保持原样 |

### 隔离环境验证记录

- PostgreSQL 18 使用 `www.zlooks.cn@5e27199` 实体建表，再由新站实体生成结构差异，结果为 0 条 DDL 变更。三表分别为 6、5、9 列，包含主键与唯一约束对应的索引在内，共 9 个索引。
- 旧站代码写入合成草稿、签发六种主题的分享并继续修改草稿。新站关闭表结构同步，未启动授权中心和用户中心，直接读取旧表。六个原链接都展示历史快照，查询参数不能覆盖主题。已撤销和已过期的链接在网页与 PDF 入口均返回 404。
- 通过新站 Gateway 下载六种旧分享的 PDF，本轮合成样本每份实收 107,989 字节，与响应长度一致。文本核对覆盖 4 页页码、历史内容和最后一条经历，未包含被隐藏的邮箱或后续草稿。
- 真实浏览器联调覆盖编辑、排序、删除条目后撤销、版本冲突、预览、分享管理及后台跨账号查阅和删除。草稿按 262,144 个 UTF-8 字节保存并完整回读，超过文档和请求体上限时分别返回 400 和 413。

验证使用合成数据。生产库的实际结构、行数、账号映射以及真实历史链接仍需按第 7 节现场核对。
