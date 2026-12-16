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

**新站基线。** `personal-website@8dd7b22` 尚无简历包。遵守[开发指引](../AGENTS.md)。所有简历页面、操作、领域校验、存储和 PDF 渲染归简历服务。通过现有 [Gateway](../packages/gateway-server/README.md) 分发。下述旧地址、旧参数是核对依据，新地址和未确认的集成方案集中列在第 5 节。

- 沿用[博客迁移方案](blog-migration.md)的本期边界。暂不接入 MCP、事件中心、Sitemap。保留头像与 Markdown 中的 URL，不在简历服务添加图片上传、资源库、压缩或代理抓取。
- 博客的 Lines 选择只属于博客。简历保留「纸间」编辑器和 6 个链接主题，旧分享各自的样式不能统一改为默认值。
- 旧版以账号本人自助管理为主。新增后台接入时保持原有私密性。管理员身份不会自动取得其他人的草稿、联系方式、分享记录或删除权。
- 本文只做迁移设计。后续由 Codex 到指定服务器执行原生 PostgreSQL 操作。没有搬库工具、脚本、管理端导入、启动时跨库同步或生产数据改动。

## 2 页面与权限

### 2.1 旧入口逐页对齐

| 原路径 | 使用者 | 必须保留 |
| --- | --- | --- |
| `/resume` | 未登录访客 | 登录入口返回当前完整站内地址。也可粘贴访问码，去首尾空白并校验后进入分享页。错误输入就地提示 |
| `/resume` | 登录本人 | 没有记录时提供空白文档。已有记录直接显示当前草稿、版本、章节目录、编辑面板、显示设置、预览、保存、分享及管理。只有已存在的简历可执行永久删除 |
| `/resume/preview` | 登录本人 | 直达时读取本人已保存版本，无记录时用空白模板，初始主题为 `navy`。编辑器内预览可使用未保存输入，返回编辑时完整保留。预览不产生链接 |
| `/resume/preview` | 未登录访客 | 和匿名编辑页一样显示登录按钮与访问码输入框，不返回草稿，不强制跳转 |
| `/resume/view/{code}` | 持有效码的访客 | 无需站点登录。只读固定公开快照、该链接主题和到期信息，提供该码对应的 PDF。旧网址参数不能覆盖主题 |
| `/-/cn.zlooks.resume.server/pdf/{code}` | 持有效码的访客 | 每次 GET 独立验证链接并生成下载。不能凭已经打开的页面或快照 ID 跳过检查 |

首页导航原条目为 `resume`、标题“简历”、顺序 220。新站通过 [Home 的发布协议](../packages/home-shared/README.md) 发布直达入口。无需把整份简历提供给站点首页编排。分享地址不得进入公开导航、搜索、站点地图或统计报表。

### 2.2 请求和返回

1. 编辑和预览从本人 Web 会话取得身份。Controller 通过[授权中心](../packages/auth-center-server/README.md)的 `authorization.web` 调用 `identity`。Model 按该用户的 UUID 查询，客户端不得指定所有者。内部调用同样检查身份。
2. 访客分享与 PDF 按码查找当前有效授权，不依赖用户资料服务。用户服务不可用时仍应能打开有效分享。不能把匿名读分享扩展到匿名读草稿。
3. 旧首屏状态包括 `anonymous`、`owner`（含无记录）、`shared`、`missing`、`unavailable`。首屏服务端提供数据，客户端挂载不重复初始化，交互就绪前不会覆盖输入。不可用时提供重试，失效时只提示联系所有者。
4. 严格区分“本人没有简历”“无权读取”“服务异常”。读取失败不能进入空白新建并覆盖已有记录。跨账号切换后清除旧用户界面状态，取消卸载页面的读写。
5. 旧元信息以个人简历为标题、简历首页为规范地址，禁用索引。避免把访问码、备注、姓名或草稿写入公开标题、预取缓存和日志。分享链接本身包含凭证，禁止复制到测试材料或运行报告。

## 3 编辑文档

### 3.1 可直接验收的编辑流程

1. 在纸面点击姓名与职业标题原位编辑，单行文本失焦后提交到本地草稿并收起。多段简介保留换行，明确完成或取消，切换字段不能丢失编辑中的简介。桌面章节目录和窄屏选择器可定位至当前章节。打开对应侧边面板只编辑当前条目，保留它在章节内的序号和已提交到本地的变化。
2. 用日期及月份选择器编辑出生日期、参加工作月份、经历和补充信息日期。展示值保持已保存日期，不能按客户端时区换成相邻日。勾选“至今”时不保留结束月。
3. 工作、项目、教育、技能和补充信息可重复添加。新建时校验条目名称及字段，确认后插到本节顶部，清空新增表单便于继续。条目标题分别取公司、项目名、学校、技能名、补充标题。
4. 章节和同节内条目都可排序。以稳定 ID 定位，找不到拖动目标或位置不变时不改内容。章节可见性跟随章节移动，排序不依赖显示设置中的勾选顺序。阅读者看不到拖动手柄。
5. 确认删除条目后，旧编辑器通过同一条提示提供 10 秒撤销入口。撤销只恢复对应条目及位置，后续新增、调整、其他章节编辑仍在。连续删除会更新同一条提示。底层恢复函数在持有两份撤销记录时支持任一恢复顺序，不要求页面增加多步撤销历史。整份简历的永久删除不支持撤销。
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
2. 创建表单显示保存版本、主题、有效期和仅本人可见的备注。从预览进入时沿用所选主题。有效期可选 1、7、30 天，原界面初始 7 天。备注去首尾空白，最长 120，不含空字符。创建前可预览公开版。提交中锁定选项，失败保留输入。
3. 在事务中锁定本人简历并复核期望版本。按 `(resume_id,source_revision)` 查找快照，同版本共用一份。没有快照时才生成公开投影。每次新分享独立生成链接，主题、备注和失效时间属于分享记录。
4. 服务端用 32 个随机字节生成无填充 base64url 访问码，格式 `^[A-Za-z0-9_-]{43}$`。只保存对访问码字符串计算的 SHA-256 摘要。创建结果只返回 `share` 和 `code`，旧浏览器使用当前站点 origin 和 `/resume/view/{code}` 拼出完整网址。明文只在创建成功时展示一次，历史列表没有找回功能。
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
- 旧渲染器使用 `NotoSansSC-Regular.otf`、`NotoSansSC-Bold.otf`。核对中文常规和粗体字体及必要许可随服务安装包可用。页脚显示页码和总页数，标题下方空间不足时避免只留标题在页尾。
- Markdown 包括列表、引用、表格、代码、脚注和文本样式。允许 HTTP、HTTPS、mailto 链接。图片使用说明或安全链接，不让生成进程访问任意远程或本地资源。只加载指定字体。
- 附件回退名为 `resume.pdf`。UTF-8 文件名使用清理过控制符和非法字符的姓名，最多取 80 个码点，再加“-简历.pdf”。无姓名时用“个人”。访问码和备注不进入文件名、正文或 PDF 元数据。
- 旧渲染器输出上限 32 MiB，旧响应每块最多 64 KiB。生成或传输时处理取消，生成失败按不可用反馈。新站需实测下载响应及缓存头，不能用 HTTP 成功的空文件代替。

## 5 操作与接入

### 5.1 原 JSON 接口逐项清单

旧前缀 `/-/cn.zlooks.resume.server/api/`。8 项均使用 POST，严格校验输入及来源。旧 `public/read` 不要求登录，仍受浏览器来源检查。旧页面直达和 PDF 独立走相应入口。

| 旧相对操作 | 输入 | 返回及副作用 |
| --- | --- | --- |
| `workspace/read` | 空对象 | 本人记录或 `resume=null`，不主动建档 |
| `draft/save` | `expectedRevision, document` | 完整记录及新版本，或冲突 |
| `draft/delete` | `expectedRevision` | 确认完成，级联删除 |
| `shares/create` | `expectedRevision, days, note, theme` | `share` 和仅此次可见的 `code`，主题省略用深蓝 |
| `shares/list` | `page` 1 至 1,000,000 | `items, page, total`，无简历返回空集 |
| `shares/revoke` | `id` 为分享 UUID | 仅处理本人链接，返回完成 |
| `shares/revoke-all` | 空对象 | 本人全部未撤销链接失效 |
| `public/read` | `code` | 只返回 `document, theme, expiresAt` |

旧错误对应未登录 401/87001、版本冲突 409/87002、无效输入 400/87003、缺失 404/87004、不可用 503/87005、来源拒绝 403/87006。区分 401 与 503，避免把临时故障显示为“请登录”。写响应丢失时先重读。创建分享无法从列表找回码，不能静默重发生成多个链接。

- 旧 JSON 请求的路径参数和查询均为空，操作参数放在严格校验的请求体中。`expectedRevision` 为非负整数。`note` 必须提供，未填写传空字符串，`theme` 可以省略。`public/read` 的非法码格式属于输入校验问题，页面直达的非法码走 `missing` 展示，不能把两者混用。
- 旧本人记录为 `id, revision, document, createdAt, updatedAt`，分享记录为 `id, revision, note, theme, createdAt, expiresAt, revokedAt, status`。其中分享的 `revision` 取自快照的 `source_revision`。删除与撤销成功结果为 `{ done: true }`。旧 JSON 操作响应带 `private, no-store`，不得返回 `owner_user_id`、`code_hash` 或完整数据库行。

### 5.2 新增后台与新站差异

| 事项 | 接入和待确认点 |
| --- | --- |
| 后台导航和页面 | 沿用[后台导航](../packages/admin-shared/README.md)，建议提供“我的简历”和“我的分享”入口，复用本人编辑器和分享管理。Admin 只开放已发布路径，普通用户仍从前台使用。后台标题与路径待确认，不引入跨账号简历管理 |
| 服务内鉴权 | Admin 检查已发布路径与管理员身份。简历服务对后台页面及相关管理入口重复核验当前管理权限，再由 Model 独立判断本人归属。可通过 [ControlShell](../packages/admin-server/README.md) 复用外壳，返回本服务 Flight |
| 服务装配 | 沿用 Ainess `defineApp`、`@ainess/model`、`publicHOMControllers`。具名页面、公开 API 和内部调用分开，Controller 装配会话、输入、错误和取消。通过[共享 UI](../packages/ui-shared/README.md)复现交互，独立[发布 RSC](../packages/rsc-shared/README.md) |
| 路由 | 现有 Gateway 需要命名空间后有具名路径，裸 `/resume` 无默认首页。`preview` 可具名，`view/{code}` 需验证页面作用域。旧链接若变更，必须有已确认的入口衔接方案。不能从数据库摘要反查旧码再挨个改链接 |
| 大文档 | Gateway 的 JSON 请求体默认上限为 65,524 字节。当前 `@ainess/rpc` 单帧正文上限为 65,536 字节，方法请求还要扣除 1 字节及方法名的 UTF-8 长度。Gateway 对封装后的完整请求检查 `rpcPayloadLimit(operation)`。普通 JSON 读写都不能承载最大合法草稿。可评估通过 Gateway 的客户端流提交文件、页面用 Flight 回填，仍需验证独立保存响应和公开读取 |
| 首屏与后续导航 | 当前工作区 `packages/gateway-server/src/views/rsc-host.ts` 设置首屏原始内联 Flight 合计上限 16 MiB，部署时复核。它不改变 JSON、RPC 单帧或 PDF 的限制。分别验证大草稿直达、刷新、站内导航、保存返回、冲突重读和未保存预览 |
| PDF 与缓存 | 现有 [HOM 响应](../packages/gateway-shared/src/protocol.ts) 的 body 为 JSON，Flight 流只服务页面。附件响应、动态码路径、私有缓存策略和取消需确认通用传输能力，不能把 PDF 转成超限 JSON 或放到公开静态目录 |
| 来源检查 | 旧站 8 项明确要求配置的 Origin。新站共享来源校验对缺头请求的语义不同，需明确兼容范围，不能默认放宽旧写入口 |

### 5.3 新增后台的调用与验收

1. “我的简历”需要复用本人草稿读取、版本保存、冲突回读、原位编辑、预览、分享与永久删除。管理员没有简历时同样显示本人空白编辑器，不提供账号列表或按他人 ID 打开的入口。
2. “我的分享”需要复用分页、主题版本、有效期、撤销一条及全部撤销。空列表允许返回本人编辑器创建。列表重读不返回旧明文码、摘要或其他人的数据。两页共用原 8 项业务操作中的相关能力，不复制保存规则或新建第二套分享表。
3. 由服务调用 `registerAdminNavigation()` 向 `navigation.publish` 发布完整快照。一级直达使用 `path`，分组使用非空 `children`，子项写服务内相对路径。相同版本内容一致才可重放，修改或撤回递增修订号。前台“简历”由 `registerFrontNavigation()` 单独发布，后台撤回不能关闭仍有效的公开分享。
4. 经 `/control/{namespace}/{...paths}` 进入后台时，Admin 先检查当前管理员和发布路径。简历服务仍通过 `identity` 和[用户中心](../packages/user-center-shared/README.md)的 `getUserAdminStatus()` 检查管理入口。普通用户自助编辑不要求管理员身份。验收时分别测试绕过菜单直达、撤权后重发、匿名持码和本人换号。

## 6 数据库字典

以下为旧实体定义。所有 UUID 和时间从原库保留，`—` 表示实体未声明默认。草稿版本由保存逻辑负责。旧库有 3 个主键、2 个单列唯一约束、2 个联合唯一约束、2 个普通索引、2 个级联外键。无用户表跨域外键。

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

先验证数据规则，再验证实际页面、下载和后台。新行为采用失败用例先行。根目录 `pnpm test` 后核对真实 PostgreSQL 并发、实际 Gateway 和浏览器。以下均为未来新服务的验收场景。

| 编号 | 操作 | 必须观察到 |
| --- | --- | --- |
| R01 | 匿名进入、输入错码、登录返回、未建简历 | 不泄露数据，码格式提示明确，登录后空文档不写库 |
| R02 | 甲乙互换记录 ID、伪造所有者、管理员访问他人草稿 | 只能访问本人，管理身份没有越权效果 |
| R03 | 首次保存并发、跨页编辑、无改动保存 | 一人一份、冲突不丢输入、无改动不增版 |
| R04 | 原位编辑后预览、切换主题再取消、返回编辑 | 未保存输入、当前主题和选择状态保留，未生成分享 |
| R05 | 章节隐藏再拖动、连续新增、提示有效期内撤销最近一次删除。另在恢复函数测试中保留两条删除记录并反序恢复 | 顺序、可见性和条目 ID 正确，不覆盖后来修改 |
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

正式开工前需落实裸路径与历史码路由、超限文档、PDF 二进制返回、本人后台入口名称及旧账号映射。本次没有执行新站功能验收或生产迁库。
