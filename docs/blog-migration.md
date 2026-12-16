# 个人博客迁移方案与服务器迁库手册

本文供 Blog 开发、联调验收和正式切换时使用。新站已在 [Blog 服务](../packages/blog-server/README.md) 接入内置 Lines 与管理页面。开发与联调使用本机隔离环境，本次未连接生产数据库。正式迁库安排在服务实现和演练之后，由 Codex 登录用户指定的服务器分步执行，逐项核对结果。

| 需要查什么 | 位置 |
| --- | --- |
| 迁什么、暂缓什么、差异在哪里 | [范围与依据](#1-范围与依据) · [接入边界](#2-接入边界) |
| Lines 如何内置、哪些行为要保持 | [前台页面](#3-前台页面) · [阅读与互动](#4-阅读与互动) · [公开操作](#5-公开操作) |
| 后台具体要增加什么 | [后台导航与管理页面](#6-后台导航与管理页面) · [管理规则](#7-管理规则) |
| 旧库各列、约束和索引 | [数据库结构](#8-数据库结构) |
| 将来如何在服务器上把旧库迁到新库 | [准备和演练](#9-服务器迁库准备和演练) · [正式执行](#10-服务器正式迁库) · [切换与回滚](#11-切换与回滚) |
| 工作顺序、测试与尚待确认的内容 | [实施与验收](#12-实施与验收) · [已确认方案与现场事项](#13-已确认方案与现场事项) |

## 1 范围与依据

### 1.1 已确认的交付边界

| 事项 | 本期处理 | 验收边界 |
| --- | --- | --- |
| 个人博客 | 在本项目 Blog 服务中迁移旧博客的数据模型、业务规则、公开阅读与管理能力 | 文章、分类、标签、独立页面、评论和回复、友链、阅读计数、点赞、搜索和归档均可用 |
| 主题 | 直接内置 `lines`「行间」，保留版式和交互 | 运行时无需独立主题服务、主题发现、租约、主题目录、主题选择或切换后台。明暗外观切换保留 |
| 后台 | **新增**由 Blog 发布的后台导航、实际管理页面和对应读写入口 | Admin 能显示导航并分发页面，管理人员可在浏览器完成原有内容操作 |
| 服务关系 | Blog 拥有业务和数据，复用现有网关、会话、用户资料、导航与页面宿主协议 | Gateway 只做通用分发和宿主装配。Admin、Home、用户中心、授权中心不接管博客业务 |
| 数据库 | 新库保持旧博客 9 张业务表的字段、类型、约束与语义。后续将旧库已有数据实际搬入新库 | 源库和目标库分离。保留 ID、关系、历史状态、版本、时间戳、统计和空值 |
| 执行方式 | 由 Codex 在服务器上用 PostgreSQL 原生命令和交互式 SQL 分步完成演练、导出、导入、对账和切换 | 不开发迁移工具、脚本、CLI、后台导入按钮、定时任务或服务启动时的跨库搬运逻辑 |

### 1.2 明确暂缓

| 暂缓项 | 本期排除 | 仍要保留 |
| --- | --- | --- |
| MCP | 旧工具、资源、提示词、会话、授权范围、注册发现及调用入口。待统一 MCP 后另行接入 | 各项管理业务在 Blog Model 中实现，后台直接使用。旧操作名仅用于核对覆盖面 |
| 图片上传与管理 | 上传、粘贴或拖入文件自动上传、素材库、选图、转码、删图、存储搬迁、媒体服务接入 | 封面 `cover_url`、友链 `logo_url`、Markdown 中已有图片地址、头像引用和展示。迁库只搬字段值 |
| 事件中心 | 事件注册、发布、消费、补发和 Outbox 轮询。新库不为此建立或导入 `event_publication_outbox` | 保留文章、页面和评论的 `version`。旧库未投递记录原地保留，不标记成功也不重放 |
| Sitemap | 提供者注册、可索引内容专用扫描、站点地图生成、聚合、通知及搜索引擎主动推送 | 页面自己的标题、摘要、规范地址、分享信息和结构化数据仍要核对 |

暂缓项不作为新服务启动依赖、后台菜单、发布成功条件或本期上线依赖。旧库如有这些系统的数据，迁库报告只说明排除范围。

### 1.3 核对基线

旧仓库 `www.zlooks.cn` 基于 `5e27199`，Blog Server `1.1.19`、Lines `1.0.21`。新仓库 `personal-website` 基于 `8dd7b22`，当前 `packages/` 下尚无 Blog 实现。以下旧路径均相对旧仓库。生产部署版本、表结构、数据量和主机信息在演练时另行实查。

| 核对对象 | 依据 |
| --- | --- |
| 页面入口与表现 | `packages/blog-theme-lines-server/hile-rsc.json`、`src/plugin/` 下的 `page.tsx`、`blog-frame.tsx`、`sidebar.tsx`、`blog-search.tsx`、`blog-interactions.tsx`、`archive-filter.tsx` 及 `test/pages.test.tsx` |
| 主题共用的数据和元信息 | `packages/blog-theme/src/definition.ts`、`data-loader.ts`、`route-inputs.ts`、`archive.ts`、`metadata-loader.ts`、`seo.ts` 和 `json-ld.ts`。保留 Lines 用到的行为 |
| 公开路径、参数和投影 | `packages/blog-shared/src/public-paths.ts`、`packages/blog-schema/src/index.ts`、`packages/blog-server/src/browser-api/http-message.ts`、`src/messages/public/`、`src/blog/public-blog-service.ts` |
| 管理功能 | `packages/blog-shared/src/management.ts`、`packages/blog-server/src/messages/management/`、`src/models/management/`、`src/blog/post-content-audit.ts` |
| 持久化与旧版本差异 | `packages/blog-server/src/persistence/entities.ts`、同目录各 `*-store.ts`、`src/migrations/index.ts`、`src/blog/post-view-cache.ts` |
| 新站接入 | [项目开发指引](../AGENTS.md)、[Gateway](../packages/gateway-server/README.md)、[页面和 HOM 协议](../packages/gateway-shared/README.md)、[RSC 发布](../packages/rsc-shared/README.md) |
| 身份与导航 | [授权中心](../packages/auth-center-server/README.md)、[用户中心查询](../packages/user-center-shared/README.md)、[前台导航](../packages/home-shared/README.md)、[后台导航](../packages/admin-shared/README.md)、[Admin 外壳](../packages/admin-server/README.md) |

清单按可观察行为计数。旧站有 **7 类 Lines 页面、17 项公开业务操作、8 个浏览器接口路径模式共 10 种 HTTP 方法组合、40 项内容管理操作、9 张业务表共 69 列**。页面聚合会复用单项查询，同一能力可以出现在多处，数量不能相加当作接口数。主题管理和 Sitemap 专用操作已单独剔除。

文中的旧路径、参数和限制描述源项目事实。新站已有协议以本仓库实现为准。新站的地址、参数、传输方式和仍需现场核对的部署事项集中列在第 13 节。

## 2 接入边界

### 2.1 从用户入口到数据

| 入口 | 调用链与归属 |
| --- | --- |
| 公开页面 | 浏览器 → Gateway 通用页面入口 → Blog 页面 Controller → Blog Model → Blog 自己的 RSC 构建与 Flight → Gateway 宿主。Blog 决定内容可见性、页面状态和错误页 |
| 公开交互 | 浏览器 → Gateway HOM → Blog 公开 Controller → 按需取得已验证身份 → Blog Model → 聚合并返回结果。搜索和纯读取不增加阅读数 |
| 后台页面 | 浏览器 → `/control/{namespace}/{已发布路径}` → Admin 校验会话、管理员和已发布路径 → Blog 再鉴权 → Blog 渲染带控制台外壳的完整 Flight |
| 后台读写 | 浏览器 → Gateway HOM → Blog 管理 Controller → 授权中心身份与用户中心当前管理员状态 → Blog Model 校验资源权限和业务约束 → Blog 库事务 |
| 导航 | Blog 主动向 Home 和 Admin 发布各自的导航快照。页面内容与权限始终由 Blog 持有。后台导航与站内独立页面的 `position` 分开维护 |

“服务独立”指业务规则、表、读写事务、前后台页面和资源生命周期都归 Blog。登录态、当前管理员和评论作者资料有实际跨服务需求。仅调用已公开的接口，不读写其他服务的表，不向 Gateway 或 Admin 加博客专用分支。

### 2.2 沿用本项目装配

- 服务包为 `@9z/blog-server`，注册名和页面命名空间均为 `blog`。首页为 `/blog/home`。
- 用 `defineApp()`、`use()` 和原生 `microListener` 装配。运行配置来自 Ainess 配置中心。Registry 通过 `REGISTRY_HOST` 和 `REGISTRY_PORT` 定位。启动、停止、资源释放遵循本项目其他页面服务的流程。
- 由 `publicHOMControllers()` 统一发布 `definePageController()` 页面与 `definePublicHOMController()` API。`src/controllers/` 仅放 Loader 装配的路由。页面文件用 `*.rsc.ts(x)`，API 用 `*.rpc.ts`。普通内部 RPC 不自动公开。
- Controller 提取路径、查询、正文、会话和取消信号，调用相应 Model 并映射响应。`@ainess/model` 操作定义输入、资源权限、可见性、读写、事务和业务错误。列表、搜索、详情和聚合共用相同的公开筛选与结果投影。
- 前台和管理端共用 Blog 的业务操作，按身份选取公开或管理字段。前端通过 [共享 UI 包](../packages/ui-shared/README.md) 复用 shadcn/ui 组件、主题和 Tailwind。保留 Lines 的视觉层次和行为，旧 Ant Design、Hile 插件与主题进程不随迁。
- 页面通过 `buildRscModule()` 独立构建。Blog 按包内发布清单返回构建目标并提供内部产物接口。正式接流量前用空缓存 Gateway 验证当前版本。旧资源缺失时由访问者手动刷新。
- 阅读去重若使用 Redis，按项目的 `ioredisFromConfig` 和 `ctx.ioredis` 使用现有配置。权威记录归 Blog PostgreSQL。释放连接、请求、订阅和渲染流时沿用框架生命周期。

### 2.3 身份与失败语义

| 场景 | 正常处理 | 无身份、无权限或依赖不可用 |
| --- | --- | --- |
| 纯公开阅读 | 只查询已发布内容。需要展示登录态时用当前会话 | 匿名可阅读。区分确定未登录与会话服务不可用，后者不给出虚假的已登录状态 |
| 登录、资料、退出 | 复用站内登录和返回地址、`/user-center/profile`。确认退出后才调用 `DELETE /-/auth-center/logout?scene=web&returnTo=…` | 取消不请求。退出失败保留当前界面并反馈。站内返回地址按现有契约校验 |
| 评论和点赞 | Blog Controller 通过 `authorization.web` 的 `identity` 取得会话身份，传给 Model 判断文章状态。评论用户和点赞用户来自已核实的会话 | 未登录拒绝写入，授权服务异常时停止本次写入。不得信任表单提交的用户 ID 或管理员标记 |
| 评论资料 | 取本页去重后的用户 ID，经 `@9z/user-center-shared/users` 的 `getUserProfile()` 获取昵称、头像、网站和简介 | 旧版支持批量资料，当前查询为单用户。资料缺失时保留评论、使用空资料展示。调用失败与账号不存在分别处理，避免整页逐条重复调用 |
| 管理页面与管理读写 | `identity` 后用 `getUserAdminStatus()` 查当前 `is_admin`。需要外壳时通过 `getUserAccount()` 取本人账号。Blog Model 最终判权 | 未登录页面沿用登录跳转，未登录 API 返回 401，非管理员或禁用账号无权管理。身份依赖异常时禁止管理操作，避免误判为有权限 |

浏览器的来源校验、会话校验和资源权限分别处理。旧站写入的来源要求与本项目 `allowsSameOriginRequest()` 对无来源头的行为有差异。已确认沿用本项目公开契约，详见第 13 节。取消信号随请求传给下游。写入已经发出而响应中断时，先重读状态再决定是否重试，尤其要避免重复创建评论和文章。

## 3 前台页面

### 3.1 Lines 路由与页面组成

下表第一列是旧站访问地址，用于链接盘点和回归测试。新站首页改为 `/blog/home`，其余六类延续表中路径。

| 旧页面 | 主内容 | 需要保留的特殊行为 |
| --- | --- | --- |
| `/blog` | 分类切换、文章总数、首篇突出展示、文章列表、分页、侧栏 | 每页 10 篇。仅第一页第一篇突出且只出现一次。侧栏最新文章始终取全站第一页 |
| `/blog/posts/{slug}` | 标题、分类、日期、阅读时长、互动、正文、目录、标签、文章导航、相关内容、评论 | 先按已发布条件读取，再统计阅读。缺失、草稿和已归档都不能透露正文 |
| `/blog/categories/{slug}` | 分类名、可选说明、文章总数、当前分类高亮、列表和内容发现 | 每页 9 篇。没有说明时省略。分类存在但无已发布文章时显示空列表。分类不存在时显示缺失页 |
| `/blog/tags/{slug}` | 以 `#` 开头的标签名、标签收录说明、筛选结果总数、文章列表和内容发现 | 每页 9 篇。只看实际关联该标签的已发布文章。标签页没有分类页顶部的分类切换条 |
| `/blog/pages/{slug}` | 独立页面标题、必填摘要、Markdown 正文、更新时间、返回首页、站点简介 | 直接访问只受发布状态控制。无文章互动、上下篇和评论区。可不在导航显示 |
| `/blog/archives` | 时间筛选、筛选后的文章总数、按时间倒序的条目、分页及月份导航 | 每页 10 篇。按 UTC 月份聚合。侧栏只放月份导航，按 Lines 实际实现和测试验收 |
| `/blog/friends` | 站点总数、名称、域名、说明、Logo 和外链 | 只显示启用记录。按 `sort_order ASC, id ASC`。无 Logo 时取名称首字符，保留非 ASCII 字符。无记录显示空态 |

### 3.2 公共框架与外观

1. 保留站点标识、名称、简介、返回站点首页入口。页头包括博客首页、归档、配置在导航的独立页面、友链、搜索、外观和用户入口。根据当前页面高亮，支持窄屏导航。
2. 页脚保留站点信息、版权、备案链接、导航页面和其他站点链接，同一链接避免重复。旧站依赖全局展示配置，新站可用数据及缺项见第 13 节。
3. 保留亮色、暗色、跟随系统三种外观。以旧 Lines 的约 1280px 内容宽度、桌面两侧 32px、窄屏 20px、主栏和侧栏 18∶6、约 40px 栏间距为视觉对照。窄屏列表、长标题和代码块不撑破页面。
4. 首页窄屏隐藏侧栏。分类、标签页的内容发现在小屏移到分页下方。文章页的移动端目录与内容发现各有位置，避免重复渲染同一组可操作控件。
5. 首页、列表、详情和站内跳转用本项目 RSC 能力。直达、刷新、前进后退、锚点和深链接均能恢复当前语境。首屏已带回的数据无须在挂载时重复请求。切换文章和卸载时取消旧请求。
6. 登录入口带回当前站内地址。登录后提供个人资料及确认退出。未登录、身份不可用、文章缺失、列表为空、网络异常是不同状态。保留必要错误和空态提示，加载时保留无进度文案的视觉反馈。

### 3.3 列表、独立页面与发现内容

- 公开文章列表只含 `published`，按 `published_at DESC, id DESC`。普通列表行保留标题链接、最多两行摘要、发布日期、分类和可选缩略图。首篇有封面时保留覆盖层和文字对比度，缺封面使用原主题的浅色折页样式。标签链接保留在文章详情及首页标签区。
- 分类条提供全部文章和各分类入口。分类数量按已发布文章统计，零篇也可展示。分类按 `sort_order ASC, id ASC`，标签按 `name ASC, id ASC`。首页、分类、标签的非法页码按旧页面解析回第 1 页。接口的参数错误另行处理。
- 公开独立页按 `sort_order ASC, id ASC`。首个侧栏页面给站点简介提供标题、摘要和详情链接，无匹配时显示站点默认简介。其余侧栏页分段显示标题、摘要和“了解更多”。独立页详情保留单独的站点介绍，不塞入整套文章发现区。
- 常规内容发现包含分类和数量、最新 5 篇文章、最新 5 条评论。评论按 `created_at DESC, id DESC`，只取已通过且所属文章仍已发布的记录，链接指向相应文章的 `#comments`，显示作者、评论节选和文章标题。
- 首页额外展示标签列表前 12 项以及最近 6 个有文章的归档月份。标签沿用名称排序，不根据使用次数另算热度。切到第二页时最新文章和月份数据不随当前页改变。
- 发布、改名、换分类、替换标签、移除展示位置、归档、删除或停用后，核对所有相关入口的下一次查询，尤其是标题链接、总数、侧栏和详情直达。

| `blog_pages.position` | 已发布可直达 | 导航区 | 侧栏区 |
| --- | --- | --- | --- |
| `NULL` | 是 | 否 | 否 |
| `navigation` | 是 | 是 | 否 |
| `sidebar` | 是 | 否 | 是 |
| `both` | 是 | 是 | 是 |

按 `navigation` 或 `sidebar` 筛选时包含 `both`，各区内同一页面只出现一次。没有提供位置筛选和显式查 `NULL` 含义不同。草稿与已归档页面在所有公开位置均不可见。

### 3.4 文章正文与文章间导航

| 项目 | 对齐要求 |
| --- | --- |
| Markdown | 保留 GFM、代码高亮、表格、列表、引用、链接和已有图片懒加载。跳过原始 HTML。外部 HTTP(S) 链接新窗口打开，使用 `noopener noreferrer`。站内链接保留页面导航 |
| 标题层级 | 页面标题为主标题。兼容历史正文中的一级标题，按二级标题显示。新文章发布前的一级标题检查另见第 7 节，迁库时不批量改写历史正文 |
| 阅读时长 | 从 Markdown 语法树取文本，不计图片替代文字与链接目标地址。汉字按 600 字/分钟，其他字母数字词按 200 词/分钟。相加后向上取整，至少 1 分钟 |
| 目录 | 解析真实的一至三级标题节点，排除空标题、代码围栏和更深层级。一级与二级落为目录二级，三级嵌套到上一二级。使用 `lines-heading-` 前缀并对重名做稳定区分，目录和正文按源位置对应 |
| 桌面阅读 | 目录吸顶，可在“目录”和“内容发现”间切换。没有标题时直接展示内容发现。锚点可复制、刷新和回退 |
| 移动端阅读 | 正文前放可折叠目录，正文后、评论前放内容发现。点击锚点跳转后可继续阅读，正文和评论不会被折叠控件遮挡 |
| 上一篇、下一篇 | 取同一公开集合中相邻的较早、较晚文章。相同发布时间比较 ID。无相邻文章时不制造无效链接 |
| 相关文章 | 按共同标签数量降序，再按发布时间和 ID 降序。排除当前文章、非公开文章及无共同标签的文章。默认最多 6 篇，查询上限 20，无结果时隐藏该区 |

### 3.5 归档与搜索

**归档。** “按发布时间浏览归档”使用已发布文章。“将文章归档”会把状态改为 `archived`，使它从公开归档中消失。

- 支持全部、单年、单月和起止月份区间。旧查询使用 `year`、`month` 及 `startYear`、`startMonth`、`endYear`、`endMonth`。年份 1970 至 9999，月份 1 至 12。单月依赖年份，区间必须四项齐全、顺序正确且不能和单选混用。
- 起止月份均包含在内。核对 UTC 月初、月末、跨年与本地日期不一致的情况。普通文章时间按本地显示，归档归属使用 UTC。
- 过滤后总数和分页只计算当前选择。月份导航独立统计全站已发布文章，按年月倒序，最多 120 个有内容的月份，按年分组。只有已应用的具体月份高亮。切换筛选从第一页开始，翻页保留筛选，重置清除时间条件。
- 表单阻止不完整或倒序区间。旧 URL 解析只采纳数字项，筛选组合校验失败时使用空筛选。非法归档页码、超过有效末页的第 2 页及以后显示缺失页。第一页面对零条结果显示空态。

**搜索。** 保留按钮和 Ctrl/Cmd + K。旧站为约 680px 宽弹窗，窄屏适配可用宽度。支持键盘上下选择、回车打开、Esc 关闭、清空和错误重试。

- 去除查询首尾空白后长度 2 至 100，默认返回 10 条，最多 20 条。输入不足时停止请求并清除旧结果。约 320ms 防抖，输入变化、关闭和卸载时取消过期请求。迟到的旧结果不能覆盖新输入。
- PostgreSQL 对标题、摘要、正文做大小写不敏感的包含匹配，转义模式通配符。用 `%`、`_`、反斜线、中文和带空格短语回归。仅搜索已发布文章，按 `updated_at DESC, id DESC`。
- 保留搜索框、无文字加载指示、无结果提示、失败重试和结果链接。关闭后焦点返回触发控件。管理端搜索可按状态访问非公开文章，两者不能共用未限定可见性的结果。

### 3.6 页面元信息

以旧 `packages/blog-theme/src/seo.ts`、`metadata-loader.ts`、`json-ld.ts` 为准。逐页比对标题、描述、规范 URL 和分页标签。归档规范链接保留有效筛选，第一页省略冗余页码。文章保留发布时间、更新时间、可用封面、Open Graph、Twitter 分享信息和安全转义的 `BlogPosting` JSON-LD。绝对地址依赖真实站点来源。

缺失内容返回相应缺失状态并标记 `noindex, nofollow`，不得泄露草稿摘要、标题或封面。元信息、HEAD 和纯详情查询均不计阅读。规范域名待部署确认，不从外部请求头推导。需在 Gateway 实际输出的 HTML 中验证元信息，传入页面标题本身无法证明这些信息完整。此项独立于暂缓的 Sitemap。

## 4 阅读与互动

### 4.1 何时计数

1. 先判断文章是否已发布。`posts/read` 只读，`posts/open` 承担阅读统计，`post-page/read` 通过一次打开取得正文与互动数据。管理预览、纯读取、元信息和资源预取不应增加阅读数。
2. 登录用户使用 `SHA-256("user:" + userId)`。匿名用户使用 `SHA-256("anonymous:" + ipAddress + "\n" + (userAgent 或空串))`。这里 `\n` 是一个换行符，摘要存为 64 位十六进制字符串。匿名请求缺少可信 IP 或命中旧版 bot、spider、crawler、slurp 等爬虫识别规则时跳过计数。
3. 每篇文章与每个主体独立计算滚动 24 小时。`counted_at >= 本次时间 - 24 小时` 时不增加，包括刚好 24 小时。重复访问不延长计数窗口。超出窗口才更新标记并将文章 `view_count` 加一。
4. 先读 Redis 近期标记。有效命中可跳过数据库计数步骤。未命中、标记无效或 Redis 临时失败时由 PostgreSQL 在同一事务中锁定文章、复核发布状态、检查并写入标记和阅读数。缓存只能在数据库操作成功后按实际计数时间写入。
5. 增加阅读数须保留文章的 `updated_at` 和 `version`，不改变编辑时间、搜索顺序或版本。标记是每个主体最近一次计数的记录，条数不能用于重算历史总阅读数。

### 4.2 点赞

- 旧站返回 `viewCount`、`likeCount` 与 `viewerState`。四种状态为 `anonymous`、`unavailable`、`liked`、`not-liked`。未登录和暂时无法验证时禁用操作并给出相应提示。
- 只允许已验证身份对已发布文章设置目标状态。点赞和取消分别表达“应有该记录”和“应无该记录”。同一文章、用户最多一行。重复提交同一目标状态不重复增减。
- 事务内锁定并复核文章状态，用 `blog_post_likes` 的真实记录数返回最新点赞数和本人状态。请求期间禁用重复操作，失败保留上一个已知状态。切换文章时丢弃旧请求结果。

### 4.3 评论、作者与站长回复

| 访问者 | 已通过 `approved` | 待审 `pending` | 已拒绝 `rejected` |
| --- | --- | --- | --- |
| 匿名、身份暂不可用 | 可见 | 不可见 | 不可见 |
| 已登录读者 | 可见 | 仅自己的可见，显示待审核 | 不可见 |
| 公开最近评论 | 已发布文章下的可见 | 不可见 | 不可见 |
| 已获授权的后台 | 可按条件查询 | 可审核 | 可重新处理 |

- 可见性先受所属文章状态限制。正文页、首次评论列表、继续加载、切换顺序和公开 API 都要一致。仅已验证用户能在已发布文章下发表评论。提交后为 `pending`，不能由客户端设置状态或伪造作者。
- 评论去除首尾空白后 1 至 2000 字符。保留编辑与预览、加粗、斜体、引用、代码、链接、有序和无序列表、长度反馈。预览禁用图片加载，历史公开评论和回复沿用安全 Markdown 展示。
- 默认最新在前，支持最早在前。以 `created_at` 和 `id` 同向稳定排序。默认每次 20 条，上限 100 条。当前文章、可见集合与顺序变化时重新取首批。加载更多按 ID 合并去重，失败可重试。切换失败保持原列表和游标。
- 提交期间阻止重复提交。失败保留输入。成功后显示本人待审评论，不能清掉等待期间刚输入的新内容。点击最新评论可定位 `#comments`。
- 显示作者昵称、头像、个人网站、简介、时间及可公开的地区和客户端标签。缺失作者资料时保留原评论并使用读者占位。原始 IP 和 User-Agent 限已授权管理端查看，不进入公开投影或公开 HTML。
- 旧站提交时生成地区和设备/浏览器快照，涉及离线 IP 地区查询与局域网识别。没有可靠信息时保留允许的空值。历史记录不根据当前设备重新解析。
- 每条评论只有一份可选站长回复。回复内容与时间同时出现或同时为空。可新增、替换、清除，修改回复不改变审核状态。拒绝评论后即使有回复也不公开。

## 5 公开操作

### 5.1 旧服务 17 项公开业务操作

下列名称相对 `packages/blog-server/src/messages/public/`。迁移时用于核对 Model 与页面组合能力，内部聚合无需全部公开成浏览器 API。

| 旧操作 | 输入与结果 | 关键限制 |
| --- | --- | --- |
| `categories/list` | 分类、说明、排序、已发布文章数 | 上限 500，含零篇分类 |
| `tags/list` | 标签 ID、名称、slug | 上限 1000，按名称和 ID 排序 |
| `friend-links/list` | 可见友链、描述、Logo | 上限 500，仅启用 |
| `pages/list` | 可选位置，返回独立页摘要 | 上限 500，含位置匹配的 `both` |
| `pages/read` | slug → 独立页详情或缺失 | 只读已发布 |
| `home/read` | 页码、页大小、月份数、最近评论数 → 当前文章页、最新文章、分类、标签、导航页、侧栏页、月份和最近评论 | 第一页可复用同一批文章，月份聚合可用 `limit=0` |
| `post-page/read` | slug 和各列表限制 → 正文、互动、评论首屏、上下篇、相关文章、导航和发现内容 | 每次打开一次，合并去重评论作者 ID |
| `posts/list` | 页码或游标、分类和标签 → 列表、总数、下一游标 | 分类、标签按 slug 过滤。只返回列表字段 |
| `posts/read` | slug → 正文或缺失 | 不计阅读 |
| `posts/open` | slug、服务端身份与客户端信息 → 正文及互动状态 | 可能计阅读，见第 4 节 |
| `posts/archive` | 日期条件、页码或游标、条目和月份限制 → 列表、总数、月份、游标 | 条目 0 至 100，月份 1 至 120 |
| `posts/connections` | slug、相关篇数 → 较早、较晚和相关文章 | 排除非公开记录和当前文章 |
| `posts/search` | 关键词、数量 → 匹配文章摘要 | 默认 10，上限 20，公开状态限定 |
| `posts/set-liked` | slug、目标状态、已验证用户 → 最新状态和数量 | 仅登录写入，按目标状态幂等 |
| `comments/list` | 文章、顺序、游标、数量与可选身份 → 可见评论和下一游标 | 游标必须属于同一可见集合 |
| `comments/create` | 文章、内容、当前作者与客户端上下文 → 新评论 | 已登录，待审核 |
| `comments/recent` | 数量 → 最近已通过评论及文章引用 | 主题默认 5，上限 20，排除隐藏文章 |

### 5.2 旧浏览器 API 核对表

旧站实际前缀为 `/-/cn.zlooks.blog.server/api/blog/`。以下列出相对路径。新站由页面 Flight 提供整篇正文和大列表，搜索、评论和点赞使用 [Blog 具名 HOM](../packages/blog-server/README.md#浏览器操作)，slug 放在查询串。

| 方法及旧相对路径 | 输入 | 成功语义 |
| --- | --- | --- |
| `GET categories` | 无 | 分类及文章数 |
| `GET tags` | 无 | 标签列表 |
| `GET friend-links` | 无 | 启用的友链 |
| `GET posts` | `limit` 默认 20、1 至 100，`page` 1 至 10000 与 UUID `cursor` 互斥，可选 `category`、`tag` | 已发布文章分页 |
| `GET posts/{slug}` | 文章 slug | 正文，不计阅读 |
| `GET search` | `q` 2 至 100 字符，`limit` 默认 10、1 至 20 | 匹配结果 |
| `GET posts/{slug}/comments` | `order` 默认 `desc`，可为 `asc`，可选 UUID `cursor`，`limit` 默认 20、1 至 100 | 当前用户可见的评论 |
| `POST posts/{slug}/comments` | 仅提交 `content` | 201，返回本人新评论 |
| `PUT likes/{slug}` | 从会话取当前用户 | 设为已点赞，返回状态和数量 |
| `DELETE likes/{slug}` | 从会话取当前用户 | 设为未点赞，返回状态和数量 |

旧接口区分无效参数或游标 400、未登录 401、来源不允许 403、文章缺失或方法不匹配 404、评论或互动状态冲突 409、认证暂不可用 503、内部异常 500。旧业务错误码包括请求无效 3001、需登录 3002、文章缺失 3004、评论拒绝 3006、路由缺失 3007、互动拒绝 3008。保留这些可区分的语义。新站使用 HTTP 状态与业务错误标识，未保留旧客户端的数值和响应封装。

## 6 后台导航与管理页面

### 6.1 新增内容与导航发布

旧项目通过 MCP 等入口执行管理操作。本期新增的工作包括后台导航发布、页面路由与外壳、管理端数据读取、表单和操作交互、管理 API、权限校验及前后台联动。后台能完成各项管理动作才算交付，单有菜单或只读列表不足以验收。

1. **前台入口。** Blog 通过 `@9z/home-shared` 的 `registerFrontNavigation()` 向 Home 发布“博客”直达链接（顺序 100），并单独发布“最新日志”可选区块（`blog/latest-posts`）。发布时保留已保存的首页排版。管理员在「编排」页添加并保存后，站点首页按发布时间倒序显示最近 5 篇已发布文章的标题链接和日期，提供“全部日志”入口。没有公开文章时显示“暂无日志”。
2. **后台入口。** Blog 通过 `@9z/admin-shared` 的 `registerAdminNavigation()` 向 `control` 的 `navigation.publish` 发布完整导航。“博客”分组依次展示文章、单页、分类、评论、友链。标签在文章编辑器中创建和选择。
3. **发布规则。** 每份快照有 `namespace`、`revision` 和 `entries`。服务内一二级 ID 统一去重。一级条目在直达 `path` 和非空 `children` 间选一，二级填写服务内相对路径，路径段间单斜线、结尾无斜线。前台与后台各按自己的快照发布。
4. **更新与撤回。** 使用递增修订号。同版本同内容可以重发。旧版本或同版异内容须识别为冲突。超时先读回确认是否已提交。撤回用更高修订号和空条目。升级或回退不能用较旧快照覆盖新状态。Blog 读取 Home 当前修订，核实 Registry 中全部在线实例属于目标构建后才以更高修订发布。部署重叠时等待，修订号与构建 ID 分离。
5. **路由约束。** Admin 的 [路径检查](../packages/admin-server/src/models/admin-navigation.model.ts) 只接受精确发布的路径。发布列表页不会自动放行其下的任意编辑页。列表、编辑和详情共用同一已发布页面，`?id={uuid}` 定位记录。
6. **渲染。** 由 Blog 通过 `@9z/admin-server/layout` 的 `ControlShell` 复用外壳。提供账号、`listAdminNavigation()` 返回的快照、当前绝对路径（不含查询串）、标题和正文。浏览器地址保留 `/control/{namespace}/{...paths}`。后台「编排」页继续由 `/control/overview` 提供。
7. **权限。** Admin 先鉴权和检查已发布路径，Blog 对自己的管理页面和管理 API 分别鉴权。直接通过 Blog 命名空间请求页面、绕开菜单调用 API、会话过期、撤权、禁用账号均不能突破权限。公开阅读入口不套用后台管理员限制。

### 6.2 新增页面和旧操作逐项对应

以下操作均为旧 `messages/management/` 下的相对操作，按资源列出。共 40 项，含 6 个 `read`。标签保留原有领域操作和写接口，后台不设独立标签页。

| 后台入口 | 旧资源 | 原有操作 | 数量 |
| --- | --- | --- | ---: |
| 文章 | `posts` | `list`、`read`、`create`、`update`、`delete`、`publish`、`archive`、`audit`、`search`、`archive-list` | 10 |
| 单页 | `pages` | `list`、`read`、`create`、`update`、`delete`、`publish`、`archive` | 7 |
| 分类 | `categories` | `list`、`read`、`create`、`update`、`delete` | 5 |
| 文章中的标签 | `tags` | `list`、`read`、`create`、`update`、`delete` | 5 |
| 评论 | `comments` | `list`、`read`、`approve`、`reject`、`reply`、`delete` | 6 |
| 友链 | `friend-links` | `list`、`read`、`create`、`update`、`delete`、`enable`、`disable` | 7 |

旧主题的 `themes/list`、`read-selection`、`read-status` 和 `select` 不在上述 40 项内。无需主题管理、事件管理、媒体管理或 Sitemap 页面。

### 6.3 文章

| 工作环节 | 管理员操作和展示内容 | 保存或失败后的处理 |
| --- | --- | --- |
| 找文章 | 查看标题、slug、分类、标签、状态、发布时间、最后更新时间。按状态和分类 ID 筛选，按创建时间和 ID 降序翻页 | 条件变化重置游标。区分空列表、无匹配、读取失败和游标失效 |
| 搜索 | 按标题、摘要、正文搜索，可限定状态。查询 2 至 100 字符，默认 10 条，上限 20 | 按更新时间和 ID 倒序。结果只需摘要，打开时按 ID 读取完整内容 |
| 按发布时间查找 | 通过 `archive-list` 查已发布文章和 UTC 月份统计，支持单年、单月、区间与游标 | 默认 50 篇、12 个月，上限 100 篇、120 个月。查看归档不会改变文章状态 |
| 新建 | 选择已有分类，填写标题、slug、可空摘要、可空封面地址、Markdown 正文及去重的标签集合 | 创建为草稿，保留返回 ID。无可选分类时给出分类入口。不能伪造分类或标签 ID |
| 编辑 | 按 ID 回填完整字段及标签。建议同页提供 Markdown 预览，复用公开渲染和目录解析 | 已发布文章保存后直接生效，保存前说明影响。失败保留未保存内容，不用旧查询结果覆盖用户输入 |
| 检查 | 对当前表单执行 `audit`，显示是否可发布、规则、字段、原因、建议和可用的行列位置 | 区分阻止发布和建议。检查本身不保存文章。修改后再次检查，最终以服务端写入时的检查为准 |
| 发布、归档 | 对明确的文章执行单项操作，显示当前状态和公开链接 | 成功后重读状态、发布时间及列表。失败保持原状态并说明原因。归档后移除所有公开入口 |
| 删除 | 只允许删除草稿或已归档文章。确认时说明标签关联、评论、点赞、阅读标记会随文章删除 | 若已发布，提示先归档。并发状态变化时以服务端判断为准，不能先从界面永久移除 |

文章写入的业务字段为 `categoryId`、`title`、`slug`、`summary`、`coverUrl`、`content`、`tagIds`，更新另带 `id`。旧操作提交完整可编辑字段，标签集合整体替换。状态和发布时间由发布、归档操作控制。客户端不直接填写阅读数、版本或创建时间。

### 6.4 单页

- 列表按创建时间、ID 降序，支持按状态和位置查找。显示标题、slug、摘要、位置、顺序、状态、发布时间和更新时间。能单独查未配置位置的页面。
- 新建和编辑字段为 `title`、`slug`、`summary`、`content`、`position`、`sortOrder`。摘要必填。位置可选不展示、导航、侧栏、两处。清除位置应明确存为 `NULL`。
- 需要草稿保存、详情回填、修改、发布、归档、再发布和删除。独立页面拥有自己的发布规则。不要附加文章分类、标签、封面、评论、点赞或文章专用的发布审查。
- 变更位置和排序后检查前台导航、侧栏首项、其他侧栏摘要及直达链接。移出导航仍能直接访问已发布页面。归档后直达也不可访问。

### 6.5 分类、文章标签和友链

| 页面 | 列表与表单 | 操作与冲突 |
| --- | --- | --- |
| 分类 | 名称、slug、可空说明、排序。按 `sort_order ASC, id ASC`。按 ID 回填详情 | 名称和 slug 各自唯一。关联任意状态文章时禁止删除，提示先迁移关联文章。排序变化同步影响分类入口 |
| 文章中的标签 | 新建和编辑文章时可选择已有标签，或填写名称和 slug 后点击“添加标签” | 名称和 slug 各自唯一。创建成功后自动选中，保存文章时写入关联，最多 20 个。创建冲突时保留表单内容 |
| 友链 | 名称、目标 URL、可空说明、可空 Logo URL、启用状态和排序。按 `sort_order ASC, id ASC` | URL 唯一。创建、编辑、启用、停用、删除分别可用。停用后前台消失，后台仍可重新启用。无上传或素材选择入口 |

### 6.6 评论

- 可按 `postId`、状态、最新或最早筛选。以创建时间和 ID 同向排序。列表和详情能识别所属文章、作者、正文、审核状态、回复、回复时间、提交时间和更新时间。
- 详情保留旧管理投影中的 IP、User-Agent、地区和客户端信息，仅对已授权管理人员返回。作者展示资料缺失不影响读取历史记录。
- 支持通过、拒绝、重新处理、回复、修改回复、清除回复和删除。回复 1 至 2000 字符或显式 `null` 清除。清除后 `replied_at` 同时清空。重复相同回复不更新时间。
- 审核操作与回复操作彼此独立。通过后检查文章评论与最近评论，拒绝后两处都不可见。删除前显示目标并确认，成功后刷新列表、游标和前台结果。无修改读者原文、伪装读者或多层回复的旧业务操作。

### 6.7 共用页面状态

管理端复用项目表单、表格、选择器、确认弹窗、反馈和分页组件。每个入口均核对首次读取、无数据、筛选无结果、键盘焦点、字段错误、提交中防重、权限失效、并发删除、请求失败和成功回读。确认窗取消后不发请求。列表加载失败保留可恢复的筛选，正文保存失败保留草稿内容。管理页面不把内部错误栈、原始数据库错误或账号凭证返回给浏览器。

## 7 管理规则

### 7.1 通用校验

- 旧管理列表使用 UUID 游标，默认 50 条、1 至 100 条。游标所指对象必须在本次筛选集合内。按对应排序字段加 ID 稳定翻页，返回 `items` 和可空 `nextCursor`。单项按 UUID 读取，删除成功能确认被删除 ID。
- 名称和标题去除首尾空白后非空。slug 规则为 `^[a-z0-9]+(?:-[a-z0-9]+)*$`。分类、标签最长 120，文章、页面最长 200。唯一性在各表内分别判断。改 slug 会改变公开地址，旧站没有要求本期新增别名表或自动重定向。
- 可空文本使用 `NULL` 表示无值，有值时遵守长度限制。排序为 PostgreSQL 有符号 32 位整数。正文保留换行和原始 Markdown，长度为 1 至 1,000,000。文章摘要可空，独立页摘要必填。
- 封面、Logo 可空，有值时为不含空白的单斜线开头站内路径或 HTTP(S) 地址，最长 2048。友链目标要求 HTTP(S)。Markdown 正文链接由原内容检查与渲染逻辑处理。
- 分类必须存在。标签 ID 最多 20 个，均存在且不重复。文章与标签关联在同一事务中写入，任一失败不得留下部分替换结果。
- 保留真实变更才推进版本的规则。文章、独立页和评论无变化时不制造新的编辑时间或版本。旧管理输入没有要求提交 `version`，不能仅因存在版本列就要求客户端提供乐观锁参数。

### 7.2 文章与独立页的状态机

| 动作 | 文章 | 独立页面 |
| --- | --- | --- |
| 创建 | `draft`，`published_at=NULL` | 同左 |
| 保存草稿或已归档内容 | 状态不变，文章字段和标签同步保存 | 状态不变，位置与排序可编辑 |
| 首次发布 | 通过文章检查后改 `published`。首次填入发布时间 | 改 `published`，填入本次发布时间 |
| 编辑已发布内容 | 真实变更须通过检查，成功后直接对外更新，保留发布时间 | 直接更新已发布内容，保留发布时间 |
| 归档 | 草稿或已发布均可变为 `archived`。保留原发布时间，包括空值 | 同左 |
| 已归档再发布 | 复用原有非空 `published_at`。若从未发布则取本次时间 | **使用本次重新发布的时间** |
| 重复发布或重复归档 | 不因状态相同重复推进版本。旧文章发布入口仍执行内容检查 | 状态相同不重复写入 |
| 删除 | 已发布时拒绝。其余状态删除后按外键级联清理 | 已发布时拒绝。其余状态可删 |

没有“发布后退回草稿”、定时发布、内容修订历史或独立副本工作流。公开归档查询只看 `published`。文章版本、文章发布时间和阅读数是三个独立维度。

### 7.3 文章检查明细

旧 `posts/audit` 使用当前 `categoryId`、`tagIds`、`title`、`summary` 和 `content`，读取实际分类、标签名称参与评估。报告包含 `publishable` 与 `findings`。每项有 `ruleId`、`severity`、`source`、`field`、`message`、`suggestion`，有定位时附 1 起始的 `line` 和 `column`。先列阻断项，最多返回 200 项。

| 级别 | 检查内容 | 处理 |
| --- | --- | --- |
| `block` | 无有效可见内容，Markdown 或 HTML 含 H1，首个标题存在但未从 H2 开始，标题为空，正文图片或链接地址无效，原始 HTML 含隐藏文字样式 | 禁止发布或对已发布文章提交该次修改，保留原文。没有标题本身不阻断 |
| `warning` | 标题少于 4 字符，汉字过半且超过 30 字符，其他标题超过 60 字符。摘要缺失、短于 30、长于 80 或与标题重复 | 提示修改，不强制拦截 |
| `warning` | 可见内容少于 300 字符，单段超过 300 字符，标题跳级或重复，图片缺替代文本或描述无意义，链接文字含义不清 | 有位置时支持定位到相应正文位置 |
| `warning` | 分类过泛，标签超过建议的 5 个，标签名称过长、过泛、规范化后重复或与分类同名 | 与标签 ID 最多 20 个的输入硬限制分开反馈 |
| `info` | 未设置标签 | 可继续发布 |

保留先写草稿、按需检查、发布时服务端再次校验的流程。检查不调用媒体上传、事件中心或搜索引擎。导入历史文章时按原始数据恢复，不通过发布接口重放历史内容。

## 8 数据库结构

旧 `entities.ts` 中的 PostgreSQL 业务表是迁移对照基线。下表按实体定义逐列列出 **数据库物理列名** 和旧实体属性名，供核对新实体映射与迁库时的显式列清单。旧实体列表还引用了共享事件 Outbox，已排除。

- 9 张业务表、69 列、9 个主键（6 个单列 UUID 主键、3 个复合主键）、7 个单列唯一约束、6 个外键、16 个显式 CHECK、10 个显式普通索引。主键和唯一约束派生的索引不计入这 10 个。
- “生成 UUID”“创建时间”“更新时间”表示旧实体写入行为。具体数据库默认表达式、扩展、时区精度与约束名称须到服务器比较。`—` 表示旧实体未声明显式默认，不代表导入时可省略该字段。
- 所有值按列直接保留，包括主键、时间戳、非默认值及空值。业务输入的 trim、正则和 URL 校验不全是数据库 CHECK，不能在搬运时把旧行重新当作表单提交。

### 8.1 分类 `blog_categories`（7 列）

| 物理列 | 实体属性 | PostgreSQL 类型 | 可空 | 默认或生成 | 含义与约束 |
| --- | --- | --- | --- | --- | --- |
| `id` | `id` | `uuid` | 否 | 生成 UUID | 主键，原记录 UUID，原值保留 |
| `name` | `name` | `varchar(100)` | 否 | — | 唯一，展示名称 |
| `slug` | `slug` | `varchar(120)` | 否 | — | 唯一，原有公开链接标识 |
| `description` | `description` | `varchar(500)` | 是 | — | 说明，区分空值和文本 |
| `sort_order` | `sortOrder` | `integer` | 否 | `0` | 前台排序，保留原值和正负号 |
| `created_at` | `createdAt` | `timestamptz` | 否 | 创建时间 | 原始创建时间 |
| `updated_at` | `updatedAt` | `timestamptz` | 否 | 更新时间 | 最后更新时间，保留原精度 |

名称和 slug 各自唯一。删除前检查所有状态的关联文章。

显式索引为 `idx_blog_categories_sort(sort_order, id)`。

### 8.2 文章 `blog_posts`（13 列）

| 物理列 | 实体属性 | PostgreSQL 类型 | 可空 | 默认或生成 | 含义与约束 |
| --- | --- | --- | --- | --- | --- |
| `id` | `id` | `uuid` | 否 | 生成 UUID | 主键，原记录 UUID，原值保留 |
| `category_id` | `categoryId` | `uuid` | 否 | — | 指向分类，必填 |
| `title` | `title` | `varchar(200)` | 否 | — | 标题 |
| `slug` | `slug` | `varchar(200)` | 否 | — | 唯一，原有公开链接标识 |
| `summary` | `summary` | `varchar(500)` | 是 | — | 文章摘要，可为空 |
| `cover_url` | `coverUrl` | `varchar(2048)` | 是 | — | 封面地址，保留原引用 |
| `content` | `content` | `text` | 否 | — | 原始 Markdown，数据库字符长度 1 至 1,000,000 |
| `status` | `status` | `varchar(16)` | 否 | `draft` | draft、published、archived |
| `published_at` | `publishedAt` | `timestamptz` | 是 | — | 发布时间，允许从草稿直接归档后仍为空 |
| `view_count` | `viewCount` | `integer` | 否 | `0` | 历次累计阅读数，非负 |
| `version` | `version` | `integer` | 否 | `1` | 正整数，保留原版本 |
| `created_at` | `createdAt` | `timestamptz` | 否 | 创建时间 | 原始创建时间 |
| `updated_at` | `updatedAt` | `timestamptz` | 否 | 更新时间 | 最后更新时间，保留原精度 |

状态和发布时间受联合检查。草稿必须无发布时间，发布必须有发布时间，已归档可以有或没有。与分类之间使用限制删除。

显式索引为 `idx_blog_posts_public(status, published_at, id)`、`idx_blog_posts_category(category_id, status, published_at, id)`。

检查约束为 `chk_blog_posts_status`、`chk_blog_posts_content_length`、`chk_blog_posts_view_count`、`chk_blog_posts_version`、`chk_blog_posts_published_at`。

### 8.3 标签 `blog_tags`（5 列）

| 物理列 | 实体属性 | PostgreSQL 类型 | 可空 | 默认或生成 | 含义与约束 |
| --- | --- | --- | --- | --- | --- |
| `id` | `id` | `uuid` | 否 | 生成 UUID | 主键，原记录 UUID，原值保留 |
| `name` | `name` | `varchar(100)` | 否 | — | 唯一，展示名称 |
| `slug` | `slug` | `varchar(120)` | 否 | — | 唯一，原有公开链接标识 |
| `created_at` | `createdAt` | `timestamptz` | 否 | 创建时间 | 原始创建时间 |
| `updated_at` | `updatedAt` | `timestamptz` | 否 | 更新时间 | 最后更新时间，保留原精度 |

没有独立的文章计数列和排序列。名称的数据库排序规则会影响展示顺序。

### 8.4 文章标签关联 `blog_post_tags`（2 列）

| 物理列 | 实体属性 | PostgreSQL 类型 | 可空 | 默认或生成 | 含义与约束 |
| --- | --- | --- | --- | --- | --- |
| `post_id` | `postId` | `uuid` | 否 | — | 复合主键第 1 列，所属文章 ID |
| `tag_id` | `tagId` | `uuid` | 否 | — | 复合主键第 2 列，关联标签 ID |

每个文章和标签组合仅一条。没有单独 ID、时间戳或标签顺序列。

显式索引为 `idx_blog_post_tags_tag(tag_id, post_id)`。

### 8.5 阅读去重标记 `blog_post_view_marks`（4 列）

| 物理列 | 实体属性 | PostgreSQL 类型 | 可空 | 默认或生成 | 含义与约束 |
| --- | --- | --- | --- | --- | --- |
| `post_id` | `postId` | `uuid` | 否 | — | 复合主键第 1 列，所属文章 ID |
| `subject_hash` | `subjectHash` | `varchar(64)` | 否 | — | 复合主键第 2 列，原主体哈希，长度恰好 64 |
| `counted_at` | `countedAt` | `timestamptz` | 否 | — | 上次实际计入阅读的时刻 |
| `updated_at` | `updatedAt` | `timestamptz` | 否 | 更新时间 | 标记行上次更新时间，区别于 counted_at |

主键表示同一篇文章中同一主体的当前标记。保留全部历史标记，不按迁移日截掉过期行。

显式索引为 `idx_blog_post_view_marks_counted_at(counted_at)`。

检查约束为 `chk_blog_post_view_marks_subject_hash`。

### 8.6 点赞 `blog_post_likes`（3 列）

| 物理列 | 实体属性 | PostgreSQL 类型 | 可空 | 默认或生成 | 含义与约束 |
| --- | --- | --- | --- | --- | --- |
| `post_id` | `postId` | `uuid` | 否 | — | 复合主键第 1 列，所属文章 ID |
| `user_id` | `userId` | `uuid` | 否 | — | 复合主键第 2 列，原用户 UUID，无用户表外键 |
| `created_at` | `createdAt` | `timestamptz` | 否 | 创建时间 | 点赞创建时间 |

同一文章与同一用户最多一条。点赞总数查询时统计，没有需要另迁的点赞计数列。

显式索引为 `idx_blog_post_likes_user(user_id, created_at)`。

### 8.7 评论 `blog_comments`（14 列）

| 物理列 | 实体属性 | PostgreSQL 类型 | 可空 | 默认或生成 | 含义与约束 |
| --- | --- | --- | --- | --- | --- |
| `id` | `id` | `uuid` | 否 | 生成 UUID | 主键，原记录 UUID，原值保留 |
| `post_id` | `postId` | `uuid` | 否 | — | 所属文章 ID |
| `user_id` | `userId` | `uuid` | 否 | — | 原用户 UUID，无用户表外键 |
| `content` | `content` | `text` | 否 | — | 评论正文，去边界空白后 1 至 2000 |
| `ip_address` | `ipAddress` | `varchar(45)` | 是 | — | 原始 IP，仅管理端 |
| `user_agent` | `userAgent` | `varchar(1024)` | 是 | — | 原始 User-Agent，仅管理端 |
| `ip_location` | `ipLocation` | `varchar(200)` | 是 | — | 提交时解析的地区 |
| `client_label` | `clientLabel` | `varchar(160)` | 是 | — | 提交时解析的客户端 |
| `reply_content` | `replyContent` | `text` | 是 | — | 站长回复，非空时去边界空白后 1 至 2000 |
| `replied_at` | `repliedAt` | `timestamptz` | 是 | — | 与回复内容成对出现 |
| `status` | `status` | `varchar(16)` | 否 | `pending` | pending、approved、rejected |
| `version` | `version` | `integer` | 否 | `1` | 正整数，保留原版本 |
| `created_at` | `createdAt` | `timestamptz` | 否 | 创建时间 | 原始创建时间 |
| `updated_at` | `updatedAt` | `timestamptz` | 否 | 更新时间 | 最后更新时间，保留原精度 |

数据库去除首尾的空格、制表、换行、回车、换页和垂直制表后检查长度。回复内容与回复时间同空或同有。只有一层站长回复，无回复子表。

显式索引为 `idx_blog_comments_post(post_id, status, created_at, id)`、`idx_blog_comments_user(user_id, created_at, id)`。

检查约束为 `chk_blog_comments_status`、`chk_blog_comments_version`、`chk_blog_comments_content_length`、`chk_blog_comments_reply_length`、`chk_blog_comments_reply_pair`。

### 8.8 友链 `blog_friend_links`（9 列）

| 物理列 | 实体属性 | PostgreSQL 类型 | 可空 | 默认或生成 | 含义与约束 |
| --- | --- | --- | --- | --- | --- |
| `id` | `id` | `uuid` | 否 | 生成 UUID | 主键，原记录 UUID，原值保留 |
| `name` | `name` | `varchar(100)` | 否 | — | 展示名称 |
| `url` | `url` | `varchar(2048)` | 否 | — | 唯一，目标站点地址 |
| `description` | `description` | `varchar(500)` | 是 | — | 说明，区分空值和文本 |
| `logo_url` | `logoUrl` | `varchar(2048)` | 是 | — | Logo 引用，保留原地址 |
| `enabled` | `enabled` | `boolean` | 否 | `true` | 是否公开展示，停用记录也迁移 |
| `sort_order` | `sortOrder` | `integer` | 否 | `0` | 前台排序，保留原值和正负号 |
| `created_at` | `createdAt` | `timestamptz` | 否 | 创建时间 | 原始创建时间 |
| `updated_at` | `updatedAt` | `timestamptz` | 否 | 更新时间 | 最后更新时间，保留原精度 |

唯一约束在目标 URL，名称无需唯一。停用状态与 Logo 空值独立。

显式索引为 `idx_blog_friend_links_public(enabled, sort_order, id)`。

### 8.9 独立页面 `blog_pages`（12 列）

| 物理列 | 实体属性 | PostgreSQL 类型 | 可空 | 默认或生成 | 含义与约束 |
| --- | --- | --- | --- | --- | --- |
| `id` | `id` | `uuid` | 否 | 生成 UUID | 主键，原记录 UUID，原值保留 |
| `title` | `title` | `varchar(200)` | 否 | — | 标题 |
| `slug` | `slug` | `varchar(200)` | 否 | — | 唯一，原有公开链接标识 |
| `summary` | `summary` | `varchar(500)` | 否 | — | 独立页摘要，必填 |
| `content` | `content` | `text` | 否 | — | 原始 Markdown，数据库字符长度 1 至 1,000,000 |
| `status` | `status` | `varchar(16)` | 否 | `draft` | draft、published、archived |
| `position` | `position` | `varchar(16)` | 是 | — | 空值、navigation、sidebar 或 both |
| `sort_order` | `sortOrder` | `integer` | 否 | `0` | 前台排序，保留原值和正负号 |
| `published_at` | `publishedAt` | `timestamptz` | 是 | — | 发布时间，允许从草稿直接归档后仍为空 |
| `version` | `version` | `integer` | 否 | `1` | 正整数，保留原版本 |
| `created_at` | `createdAt` | `timestamptz` | 否 | 创建时间 | 原始创建时间 |
| `updated_at` | `updatedAt` | `timestamptz` | 否 | 更新时间 | 最后更新时间，保留原精度 |

发布时间约束与文章相同。位置检查必须支持 both。公开 URL 的 slug 与文章分表唯一。

显式索引为 `idx_blog_pages_public(status, position, sort_order, id)`。

检查约束为 `chk_blog_pages_status`、`chk_blog_pages_position_with_both`、`chk_blog_pages_content_length`、`chk_blog_pages_version`、`chk_blog_pages_published_at`。

### 8.10 外键与删除影响

| 外键 | 引用列 | 被引用列 | 删除父记录时 |
| --- | --- | --- | --- |
| `fk_blog_posts_category` | `blog_posts.category_id` | `blog_categories.id` | `RESTRICT`，分类仍有文章时拒绝 |
| `fk_blog_post_tags_post` | `blog_post_tags.post_id` | `blog_posts.id` | `CASCADE`，清理文章标签关联 |
| `fk_blog_post_tags_tag` | `blog_post_tags.tag_id` | `blog_tags.id` | `CASCADE`，只清理关联 |
| `fk_blog_post_view_marks_post` | `blog_post_view_marks.post_id` | `blog_posts.id` | `CASCADE`，清理阅读标记 |
| `fk_blog_post_likes_post` | `blog_post_likes.post_id` | `blog_posts.id` | `CASCADE`，清理点赞 |
| `fk_blog_comments_post` | `blog_comments.post_id` | `blog_posts.id` | `CASCADE`，清理评论及其内嵌回复 |

`blog_comments.user_id` 和 `blog_post_likes.user_id` 均为 UUID，无跨服务数据库外键。数据库能成功导入这两列无法证明新站账号对应正确。账号归属须按第 9 节另查。

## 9 服务器迁库准备和演练

### 9.1 执行责任与迁移方式

**后续由 Codex 登录指定服务器执行。** 届时使用服务器已有的 PostgreSQL 客户端和数据库会话逐项检查、备份、搬运、对账。每一步根据实际输出决定下一步，遇到差异先查明原因。用户无需复制命令自行执行。仓库中不新增搬库工具、SQL 文件、自动化脚本、迁移包、管理接口或跨库运行时依赖。

建议采用 **隔离演练 → 短期停止旧博客全部写入 → 一致快照全量搬迁 → 新库对账 → 切换流量 → 观察**。先用演练结果测出实际耗时，再决定窗口。此方案不承诺零停机。若实测数据规模或允许的停止时间不支持全量切换，先报告耗时与差距，另行决定策略。

| 原因 | 对操作的影响 |
| --- | --- |
| 阅读计数保留文章 `updated_at` | 只取较新的文章会漏计数。打开详情的 GET 请求也要纳入停写 |
| 取消点赞、删标签关联、删评论会物理删除行 | 按时间追加无法发现已经消失的关系。正式切换使用新的完整快照 |
| 同一文章下的评论、标签、阅读与点赞来自不同表 | 分开在不同时间查询会拼出从未同时存在的状态。9 张表从同一只读快照导出 |
| 新站已经有用户、授权、导航等领域 | 只操作 Blog 9 张表，不能把旧站整库恢复到新站库，不能覆盖新站账号、会话、导航或其他领域表 |
| 旧站有事件、Redis 和外部图片 | 保留表内版本、URL、阅读总数和去重标记。旧事件、Redis 键和磁盘图片不作为本次搬运对象 |

### 9.2 到服务器后先确认哪些事实

| 检查项 | 核对方式和记录 | 遇到差异的处理 |
| --- | --- | --- |
| 主机与连接 | 在授权环境识别旧站和新站服务实例、连接入口、数据库、schema、主从角色、实际服务使用的配置。分别标明源库、演练库和目标库 | 同名库、来源不明、目标为只读副本或两端实际指向同一库时暂停写操作 |
| 版本与权限 | 核对服务部署版本、PostgreSQL 服务端和 `psql`、`pg_dump`、`pg_restore` 版本。源账号只读且能读取完整数据。目标账号能对指定表导入和查询 | 缺权限、行级安全导致只读到部分数据、依赖扩展缺失时先解决可见性和恢复条件 |
| 表结构 | 逐列比对第 8 节、服务器旧库和新库。核对外键、CHECK、唯一性、索引、触发器、默认值、字符集、排序规则、时区与时间精度 | 旧版本 `version` 差异按 9.4 处理。其他差异列出实际定义、受影响行数和选项，暂停有损转换 |
| 规模与容量 | 表和索引大小、精确行数、正文最大字节数、备份、导出、回读所需空间、目标写入和 WAL 余量、传输耗时 | 以演练测得的导出、传输、导入、验证和回退时间安排窗口，避免用猜测值承诺时长 |
| 新库已有数据 | 目标 Blog 表应按新服务已核对的实体准备好。确认 9 张表实际为空，并核实未接收请求 | 如果已有测试数据或生产记录，先区分来源。保留已有数据，优先准备独立空目标。没有合并或清空授权时不覆盖 |
| 业务入口 | 盘点旧站所有副本、读写任务、旧 MCP 管理入口、页面分发、脚本和仍在使用旧库的连接 | 没有掌握完整写入路径前只能做只读盘点和隔离演练 |
| 账号及资源 | 统计评论与点赞引用的用户 ID、内部站点链接、封面和 Logo 引用、Markdown 图片及旧域名分布 | 依赖未就绪时列明缺失与影响，不能将未知作者绑定到错误账号，不能顺便迁图片 |
| 备份与回退 | 确认旧服务版本、路由分发、目标初始状态、备份存放位置、恢复权限和可用旧站 | 完成隔离恢复验证后再安排正式切换。未知域名、路径、账号和窗口不在本文虚构 |

**连接核实示例。** 以下为届时在服务器交互会话中分别执行的检查片段。`public` 仅作 schema 示例，必须先核对实际配置。输出中的内部地址、角色名和数据库名只留在受控环境。文档、代码库与普通日志均不记录密码、连接串或业务原文。

```sql
SELECT current_database() AS database_name, current_user AS login_role,
       inet_server_addr() AS server_address, inet_server_port() AS server_port,
       current_schema() AS selected_schema, pg_is_in_recovery() AS is_replica,
       current_setting('transaction_read_only') AS read_only,
       current_setting('server_version') AS pg_version,
       current_setting('server_encoding') AS encoding,
       current_setting('TimeZone') AS timezone;

SELECT datcollate, datctype
FROM pg_database
WHERE datname = current_database();
```

**结构核实示例。** 先列出数据库实际结构，比较列名、类型、长度、可空、默认、时间精度。物理顺序不同也必须按具名列导出和导入。

```sql
SELECT table_schema, table_name, ordinal_position, column_name, udt_name,
       character_maximum_length, datetime_precision, is_nullable, column_default
FROM information_schema.columns
WHERE table_schema = 'public'
  AND table_name IN (
    'blog_categories', 'blog_posts', 'blog_tags', 'blog_post_tags',
    'blog_post_view_marks', 'blog_post_likes', 'blog_comments',
    'blog_friend_links', 'blog_pages'
  )
ORDER BY table_name, ordinal_position;
```

在 `psql` 中逐张执行 `\d+ public.blog_posts` 这样的描述命令，结合 `pg_constraint` 的定义及验证状态、`pg_indexes` 和实际触发器确认约束。额外对象单独登记。不能从表名前缀推断它属于搬运范围。检查默认生成 UUID 的函数和依赖是否在目标环境可用。UUID 主键不需要按最大 ID 重置自增序列。

### 9.3 用户身份是单独的核对项

旧 `packages/user-server/src/persistence/entities.ts` 和新 [用户实体](../packages/user-center-server/src/entities/user.ts) 都包含 UUID 身份，但账号结构与授权体系有差异。只迁博客数据时不能推定两个系统已自动使用同一批用户。

1. 从评论和点赞取 `user_id` 的去重并集，分别统计仅评论、仅点赞、两处都有的数量。先在受控范围核对同一用户是否沿用原 UUID。新站资料通过用户中心公开能力核实，不给 Blog 增加跨库查询。
2. 对原 UUID 与新身份已确认一致的记录，原样迁入。核查昵称、头像等资料展示，以及登录后本人待审评论、点赞和取消点赞是否属于原账号。
3. 旧用户不存在、停用、新站尚未迁入、同一 ID 实际为不同人、一个旧 ID 对应多个新 ID 要分别统计。保留源数据，不能按昵称或头像猜测，也不自动创建账号、删除记录或把所有记录挂到站长名下。
4. 若必须换 ID，先核准明确的一一对应关系和例外处理。检查重映射会不会产生重复的 `(post_id,user_id)`。无法确定归属时暂停相关切换，报告受影响的评论、点赞与访问权限。此处没有默认批准改写 ID。
5. 阅读标记只有 `subject_hash`，无法从中直接还原用户或匿名 IP。默认逐行保留。UUID 变化会影响已登录用户在旧 24 小时窗口内的去重。即便可用已知旧 ID 计算哈希，也不能假定每条标记都能安全重算。对重复计数影响单独说明并在切换前确定处理方式。

可用以下只读汇总在源、目标分别核对用户引用规模。该查询不会返回用户明细，也不能代替身份归属核对。

```sql
WITH commenters AS (SELECT DISTINCT user_id FROM public.blog_comments),
     likers AS (SELECT DISTINCT user_id FROM public.blog_post_likes)
SELECT count(*) AS distinct_users,
       count(*) FILTER (WHERE l.user_id IS NULL) AS comments_only,
       count(*) FILTER (WHERE c.user_id IS NULL) AS likes_only,
       count(*) FILTER (WHERE c.user_id IS NOT NULL AND l.user_id IS NOT NULL) AS both
FROM commenters c FULL JOIN likers l ON c.user_id = l.user_id;
```

### 9.4 旧库版本差异与数据质量

旧仓库存在 `20260909-backfill-blog-event-versions`，涉及 `blog_posts`、`blog_comments`、`blog_pages` 三张表。即使事件中心暂缓，版本仍属原业务表的一部分。先根据服务器列定义决定读法。

| 实际状态 | 服务器处理 | 对账口径 |
| --- | --- | --- |
| 列存在且均为正整数 | 按原列搬运，不能统一设为 1 | 每行与源值相等 |
| 列存在且部分为空 | 先计数并记录涉及的键，在隔离副本或导出投影中仅对空值按旧逻辑使用 `COALESCE(version, 1)` | 记录补值行数。原非空值逐一相同 |
| 旧表完全缺列 | 仅对确认为对应旧版的表，在导出列的版本位置使用 `1::integer AS version` | 补值数等于该表行数。保留原始只读备份和差异说明 |
| 有非正数、类型异常、其他列缺失、位置不兼容或源有额外业务字段 | 停止相关表导入，先列出实际结构、数据量和处理选择 | 不强制转换、不截断、不吞掉额外字段、不在旧库执行自动同步 |

其他预检项包括必填空值、重复主键和唯一键、状态与发布时间冲突、负阅读数、正文长度、单篇标签超限、空回复与回复时间不匹配、非法位置、孤儿引用。历史内容可能不符合当前编辑建议，迁库不对它自动改标题、生成摘要、重写 Markdown 或重新发布。能入库但应用无法解析的行同样登记并在演练中验证。

### 9.5 备份与隔离演练

1. **准备隔离空间。** 选择与生产分开的演练数据库或隔离环境。明确哪些会话指向演练库，禁止演练服务注册到生产导航或对外接收请求。使用受限目录保存备份与对账文件，传输使用服务器间受保护的通道。
2. **备份源数据。** 在服务器上用 `pg_dump` 的自定义归档格式对核实后的 9 张表逐一指定 `--table`，包含结构和数据，保留原始版本。记录数据库版本、快照时间、归档大小、校验值和表清单。另查角色、扩展及其他外部依赖。只选表的归档未必自带这些依赖。
3. **验证能恢复。** 先查看 `pg_restore --list` 中的对象，再把备份恢复到专用空演练库验证结构、行数和关键关系。备份能列出目录不等于能恢复。演练恢复不能指向生产目标或覆盖其他领域。
4. **准备目标。** 新库业务结构由新 Blog 的正常建表方式准备并与第 8 节核对，建表与搬数据分开。禁止把新服务指向旧库运行 TypeORM 同步。旧实例、演练实例和正式新实例分别核实连接目标。
5. **真实演练。** 在隔离环境按第 10 节完整走一遍导出、传输、导入、双向核验及第 11 节回退流程。使用原有数据特征验证编码、跨月时间、长正文、图片引用、空值、非默认版本、回复和复合键。演练期间源站若仍写入，仅和同一次快照比对。
6. **记录结果。** 分别记录各阶段耗时、最大文件、磁盘峰值、异常数、目标发布版本、校验结论和回退耗时。中断一次演练导入，验证未提交事务回滚，再用空演练目标重做。正式迁移另取停写后的全新快照，不能直接把演练库切成生产。

## 10 服务器正式迁库

以下是后续在服务器上的人工操作顺序。实际库名、主机名、schema、维护窗口和受控目录由现场确认，本文没有可一键运行的整批命令。各段 SQL 是便于当场核实的单项示例。执行到下一步前先记录该步输出，未达预期就停止推进。

### 10.1 开始窗口并停写

1. 复核演练结论、备份恢复记录、目标版本和回退入口。记录窗口开始时刻、旧站当前分发目标、新站未接流量状态、双方数据库标识，以及允许的最长维护时间。
2. 只对旧 Blog 做维护隔离。暂停旧后台、MCP、API 写入及其他能修改这 9 张表的任务。检查所有副本和仍运行的旧入口。**普通读者打开文章详情也可能写库**，因此详情打开链路也要暂停或隔离。
3. 排空已接收的请求和未完成事务。确认没有仍可写这批表的旧实例或旁路任务。新站在导入和基线对账完成前同样保持无写入。单纯观察两次行数相同不能证明停止写入。
4. 记录停写时刻。源库只读连接核实对象清单，制作本次正式归档并核对校验值。目标保留迁入前结构和数据备份。共享数据库只保护和恢复 Blog 拥有的对象，禁止全库回灌。
5. 若发现停写后仍有业务提交，当前快照不能直接使用。找出写入来源，重新停写、排空并取得正式快照。若窗口不足，按第 11 节回退并重排。

### 10.2 在旧库取得同一份数据

使用服务器上的一个 `psql` 会话完成 9 张表的只读快照。先核对 `\conninfo`、当前数据库、角色和 schema，确定受控工作目录。示例使用 COPY 文本格式。两端保持相同编码、UTC 和 ISO 日期格式，避免客户端把精确时间先转换为毫秒。

```sql
BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL TIME ZONE 'UTC';
SET LOCAL DateStyle TO 'ISO, YMD';
SET LOCAL client_encoding TO 'UTF8';
SELECT current_database(), transaction_timestamp(), current_setting('transaction_read_only');
```

在同一事务内取得逐表精确行数、状态汇总、关联检查和全列导出数据。以下为单张表的 `psql` 示例，`\copy` 要在一行内输入。使用当次服务器上受控的新目录，避免覆盖上次文件。

```text
\copy (SELECT id, category_id, title, slug, summary, cover_url, content, status, published_at, view_count, version, created_at, updated_at FROM public.blog_posts ORDER BY id) TO 'blog_posts.copy' WITH (FORMAT text)
```

- `\copy` 文件位于运行 `psql` 的那台服务器。每表一个文件，采用明确列顺序和稳定主键顺序。不可用电子表格、文本编辑器或逐行拼接改写 COPY 文件。保留 PostgreSQL 对 `NULL`、空字符串、制表、换行、反斜线和 Unicode 的区分。
- 按下表逐张执行，核对每次 `COPY n` 与相同快照下的 `count(*)`。完成导出和汇总再结束只读事务。源连接中断后从新的完整快照重来，不能把前后两个事务导出的表混合使用。
- 对每份文件记录表名、列清单、行数、文件大小和 SHA-256。跨主机时通过受保护通道传送到目标服务器的受限目录，核对传输前后大小与 SHA-256 完全一致。归档和导出文件中可能有草稿、IP、User-Agent，禁止放在 Web 可访问目录或提交到仓库。

### 10.3 显式列清单和依赖顺序

源端查询、目标端导入、目标端重新导出均用同一列序。下列顺序可直接满足 6 个外键。排序字段用于生成可重复比较的数据文件。时间和 ID 均不重新生成。

| 顺序 | 表 | 导出及导入列，按以下次序 | 对账排序 |
| ---: | --- | --- | --- |
| 1 | `blog_categories` | `id, name, slug, description, sort_order, created_at, updated_at` | `id` |
| 2 | `blog_tags` | `id, name, slug, created_at, updated_at` | `id` |
| 3 | `blog_friend_links` | `id, name, url, description, logo_url, enabled, sort_order, created_at, updated_at` | `id` |
| 4 | `blog_pages` | `id, title, slug, summary, content, status, position, sort_order, published_at, version, created_at, updated_at` | `id` |
| 5 | `blog_posts` | `id, category_id, title, slug, summary, cover_url, content, status, published_at, view_count, version, created_at, updated_at` | `id` |
| 6 | `blog_post_tags` | `post_id, tag_id` | `post_id, tag_id` |
| 7 | `blog_comments` | `id, post_id, user_id, content, ip_address, user_agent, ip_location, client_label, reply_content, replied_at, status, version, created_at, updated_at` | `id` |
| 8 | `blog_post_likes` | `post_id, user_id, created_at` | `post_id, user_id` |
| 9 | `blog_post_view_marks` | `post_id, subject_hash, counted_at, updated_at` | `post_id, subject_hash COLLATE "C"` |

若某表旧版缺少 `version`，按 9.4 在旧端投影中补齐对应位置。原始备份保留原样。目标端始终写入完整列。除已核准的差异外，不重排分类顺序、不变更 URL、不重新审核、不填空摘要、不修改状态、不合并重复 ID。

### 10.4 在目标库逐表导入

1. 再次核对新库身份、目标 schema、表结构和初始行数。确认导入连接不会触及源库，目标 Blog 尚未对外服务。保留约束、唯一性、外键和正常检查。
2. 在目标 `psql` 会话中启用 `\set ON_ERROR_STOP on`。开启单个读写事务，设置与导出端一致的时区、日期格式和客户端编码。用 10.5 的精确计数复查目标 9 张表为空，确认没有其他写入。

```sql
BEGIN TRANSACTION READ WRITE;
SET LOCAL TIME ZONE 'UTC';
SET LOCAL DateStyle TO 'ISO, YMD';
SET LOCAL client_encoding TO 'UTF8';
SELECT current_database(), current_setting('transaction_read_only'),
       current_setting('TimeZone'), current_setting('DateStyle'), current_setting('client_encoding');
```

`SET LOCAL` 仅在当前事务有效。另开连接或再次开始事务时需要重新设置。相同的 `timestamptz` 可能在一端导出为 `+00`、另一端导出为 `+08`。即使表示同一时刻，文件摘要也会不同。回读比较必须在设置生效的会话和事务中进行。

3. 逐张使用 `\copy` 指定表和完整列名，按 10.3 顺序导入。每次检查返回行数和错误。以下为前 4 张表完成后导入文章的单表示例。

```text
\copy public.blog_posts (id, category_id, title, slug, summary, cover_url, content, status, published_at, view_count, version, created_at, updated_at) FROM 'blog_posts.copy' WITH (FORMAT text)
```

4. 发生类型、长度、编码、唯一键、外键、CHECK 或空间错误时，记录表、错误类型及可安全记录的定位信息。执行 `ROLLBACK`，复查原目标状态。在受限环境查证原因，避免错误原文携带长正文或 IP。不能关闭约束、跳过失败行、`ON CONFLICT DO NOTHING` 或无条件覆盖。
5. 同一个目标会话能看到尚未提交的数据。按 10.5 至 10.7 逐项比对。在当前事务重新导出到**不同目录**，禁止写回源导出文件。任何未解释差异都先回滚。跨库直接执行 `EXCEPT` 没有共同查询上下文，本方案通过两端有序文件比较，无需给业务服务增加跨库连接。
6. 全部通过后再在该会话执行 `COMMIT`。如果提交时断线，先通过新连接确认实际提交结果，不能直接重新导入。提交后仍保持新站隔离，另开只读会话复查行数、关键指标和样本。按实际规模对已导入的 Blog 表更新查询统计信息。

### 10.5 源、目标两端的行数和业务对账

逐表精确计数包括零行表。下列查询在源快照和目标会话各执行一次。对账记录填入实际输出，不能拿统计估算值代替。

```sql
SELECT 'blog_categories' AS relation, count(*) AS rows_total FROM public.blog_categories
UNION ALL SELECT 'blog_tags', count(*) FROM public.blog_tags
UNION ALL SELECT 'blog_friend_links', count(*) FROM public.blog_friend_links
UNION ALL SELECT 'blog_pages', count(*) FROM public.blog_pages
UNION ALL SELECT 'blog_posts', count(*) FROM public.blog_posts
UNION ALL SELECT 'blog_post_tags', count(*) FROM public.blog_post_tags
UNION ALL SELECT 'blog_comments', count(*) FROM public.blog_comments
UNION ALL SELECT 'blog_post_likes', count(*) FROM public.blog_post_likes
UNION ALL SELECT 'blog_post_view_marks', count(*) FROM public.blog_post_view_marks
ORDER BY relation;
```

```sql
SELECT status, count(*) AS posts, count(published_at) AS with_publish_time,
       coalesce(sum(view_count), 0) AS total_views,
       max(octet_length(content)) AS largest_body_bytes
FROM public.blog_posts GROUP BY status ORDER BY status;

SELECT status, position, count(*) AS pages, count(published_at) AS with_publish_time
FROM public.blog_pages GROUP BY status, position ORDER BY status, position NULLS FIRST;

SELECT status, count(*) AS comments, count(reply_content) AS with_reply,
       count(*) FILTER (WHERE (reply_content IS NULL) <> (replied_at IS NULL)) AS bad_pairs
FROM public.blog_comments GROUP BY status ORDER BY status;

SELECT enabled, count(*) AS links, count(logo_url) AS with_logo
FROM public.blog_friend_links GROUP BY enabled ORDER BY enabled;

SELECT date_trunc('month', published_at AT TIME ZONE 'UTC') AS month_utc, count(*) AS posts
FROM public.blog_posts WHERE status = 'published'
GROUP BY 1 ORDER BY 1 DESC;
```

| 表或关系 | 除行数外需对比 | 典型漏迁表现 |
| --- | --- | --- |
| 分类、标签 | 名称、slug、排序、零篇分类、每分类已发布数、同一排序值下的顺序 | 分类条数量不对，标签页跳转失效 |
| 文章 | 各状态、分类、月度总数、首尾发布时间、空摘要和空封面数、各版本数量、每篇阅读数及总和 | 草稿遗漏，归档月份变化，搜索顺序变化，阅读数被清零 |
| 独立页 | 状态与位置交叉分组，特别是 `NULL`、`both`、排序、版本、首个侧栏页面 | 导航和侧栏重复或消失，直达旧页面报错 |
| 文章标签 | 比较全部复合键、每篇标签数及实际标签 ID 集合 | 文章数量相同但分类发现和相关文章错误 |
| 评论 | 状态、作者、文章、每篇评论数、待审与拒绝数、回复对、快照空值数与版本分布 | 只迁了公开评论，回复丢失，误显其他用户待审内容 |
| 点赞 | 全部文章与用户组合、每篇点赞数和去重用户数 | 总数相等但用户归属错误 |
| 阅读标记 | 全部文章与主体哈希组合、计数时刻、更新时间、同一固定时间点往前 24 小时内的标记数 | 新站刷新重复计数。两端用同一参考时刻，不能分别取各自的当前时间 |
| 友链 | 启停分组、URL、缺 Logo 数、排序和目标外链 | 停用记录重现或老链接失效 |

### 10.6 六条引用关系核对

以下结果在源快照和目标各自应为 6 行且 `orphans` 全部为 0。异常时按关系定位缺失父键，不自行补造分类、标签或文章。

```sql
SELECT 'posts.category' AS edge, count(*) AS orphans
FROM public.blog_posts p LEFT JOIN public.blog_categories c ON c.id = p.category_id
WHERE c.id IS NULL
UNION ALL
SELECT 'post_tags.post', count(*)
FROM public.blog_post_tags x LEFT JOIN public.blog_posts p ON p.id = x.post_id
WHERE p.id IS NULL
UNION ALL
SELECT 'post_tags.tag', count(*)
FROM public.blog_post_tags x LEFT JOIN public.blog_tags t ON t.id = x.tag_id
WHERE t.id IS NULL
UNION ALL
SELECT 'comments.post', count(*)
FROM public.blog_comments x LEFT JOIN public.blog_posts p ON p.id = x.post_id
WHERE p.id IS NULL
UNION ALL
SELECT 'post_likes.post', count(*)
FROM public.blog_post_likes x LEFT JOIN public.blog_posts p ON p.id = x.post_id
WHERE p.id IS NULL
UNION ALL
SELECT 'post_view_marks.post', count(*)
FROM public.blog_post_view_marks x LEFT JOIN public.blog_posts p ON p.id = x.post_id
WHERE p.id IS NULL;
```

### 10.7 全字段一致性与异常定位

1. 在目标会话内使用 10.2 的有序查询方式，对全部 9 张表按 10.3 的列与排序重新导出，使用独立的目标文件名。先比较大小及 SHA-256。传输校验只证明文件在路上未损坏，这一步还要证明写入数据库再读出仍相同。
2. 两端对比基准为同一正式快照、同一组列、同一排序、同一编码和时间格式。每表逐一核对。新旧客户环境导致输出格式不同时，先统一格式重新导出。若有 9.4 的版本补值，核对原始值、补值清单和投影后的导出结果三者一致。
3. 若摘要不同，按同一主键区间缩小范围，再比较源有目标无、目标有源无、同一主键字段不同三类。复合键必须完整比较。正文核对字节长度、换行、转义、表情、代码围栏、站内链接和图片地址。时间按同一时刻比较，保留数据库精度。
4. 不把正文、私密草稿、用户资料、原始 IP、UA、完整哈希或连接凭证贴到公开报告。报告仅写表名、字段、计数、差异类别、是否解决及复核结论。实际备份与核验文件由服务器受限保存。
5. 重跑时先确认上次是否已提交。未提交已回滚的空目标可以从同一套已核实文件重新导入。旧站若已经恢复写入，应重新生成停写快照。已提交或已有业务数据的目标不能直接叠加第二遍。

## 11 切换与回滚

### 11.1 切换前的放行条件

- [ ] 旧 Blog 全部写入已停，旧服务版本、旧库标识、正式快照和目标迁入前备份均可定位。隔离恢复已验证。
- [ ] 新库 9 表结构和预期相符，9 张表全列核验一致，6 条外键检查零孤儿。用户身份、版本补值和其他已确认差异有单独清单，无未知差异。
- [ ] 新站连接确实指向核对过的目标数据库与 schema。所有 Blog 副本使用同一目标，服务重启不会重新导入、重置版本或触发未核准的结构变更。
- [ ] 已确认文章直达、首页、站内链接、规范地址、前台导航和后台已发布路径。Gateway 可按版本拉取新 RSC 构建，旧资源缺失时手动刷新可恢复。
- [ ] 有效的登录、当前管理员状态、评论资料和旧用户映射已验证。已有封面、Logo 和正文图片可用性已核对，无法访问的引用单独列明原因和影响。
- [ ] 核对阅读去重缓存不会混用演练、旧站或其他业务的键。无需搬 Redis 缓存。优先让新站从已迁移的 PostgreSQL 标记恢复去重。禁止清空共享 Redis。
- [ ] 已确认正式流量切换方式、观察范围以及出现问题时的回退操作。已有跨服务协议仍通用，未引入网关博客专用代码。

### 11.2 开放顺序

1. 保持外部写入口隔离，启动指向目标库的 Blog 实例。检查注册、公开清单、页面构建、数据库和必要依赖。先在受控入口执行无副作用检查，如公开列表、搜索、纯详情读取和后台只读页面。
2. 核对 HTML、Flight、CSS 和浏览器资源均来自正确构建。访问草稿和已归档内容应得到缺失结果。检查普通用户不能进入后台。先前会产生计数的文章页面和写操作已在演练环境测过，不要在全列对账前用它们探活。
3. 按部署环境现有分发方式切换到新 Blog。核对 Home 的博客链接和 Admin 快照，避免两套站点同时接收写入。导航发布与数据库提交不在同一事务中，任一环节失败都要检查实际生效状态。
4. 记录**新库首次允许业务写入的时间**。从此刻起，即使尚无管理操作，阅读标记也可能变化。恢复正常访问后，用实际请求检查详情、阅读去重、搜索、评论可见性、点赞和后台。涉及创建、删除、审核或公开发布的测试使用隔离演练数据，正式站点只执行已授权的业务操作。
5. 观察请求错误、响应超限、数据库异常、连接占用、锁等待、评论或点赞失败、重复计数、404 旧链接、后台权限和 RSC 资源加载。与切换前基线比较时分开记录切换后的真实增量。
6. 确认稳定后保留回退所需旧库、旧构建和备份。按现场数据保留要求处理服务器上的受限副本和中间文件。迁移任务没有删除旧库或永久下线其他服务的授权。

### 11.3 回滚按数据是否发生变化区分

| 现场状态 | 处理顺序 | 必须验证 |
| --- | --- | --- |
| 导出前或导出中失败 | 中止当前快照，保留原库。若不能在窗口内完成，恢复旧分发和旧站写入 | 旧站仍连原库。恢复后发生的新数据纳入下次全量快照 |
| 目标导入未提交 | 目标会话 `ROLLBACK`，断线时先确认事务结果。保留失败清单，必要时恢复旧站 | 目标没有部分写入。无业务流量指向半成品库 |
| 目标已提交但新站尚无新写入 | 隔离新实例，恢复旧分发、旧入口和所需导航快照，再恢复旧站写入 | 先证明新库没有新业务写入。旧 RSC、权限、公开状态和详情均恢复正常 |
| 新站已经接收写入，或无法证明没有写入 | **先同时阻止两边继续写入，保全新库现场和两端快照。不得直接指回旧库并放开写入** | 按 11.4 评估差异、确认恢复方向，确保新数据不丢失、权限不串号 |
| 单纯页面或资源版本异常 | 核实旧版本与当前数据库兼容性。兼容时优先回退到可读当前目标库的已验证构建 | RSC 目标和资源一致，仍只有一个写库。不能假设旧 Hile 服务能直接使用新站运行环境 |

### 11.4 新库已有写入后的处理

- 以正式导入基线、旧库当前状态、新库当前状态做三方核对，先判断旧库是否意外继续写入。按完整主键找新增、删除、同键不同值。用户 ID 若有核准映射，在比较前先对齐身份。
- 单独核对新增或删除的点赞、标签关联、评论状态与回复、文章修改和删除、页面位置、友链、阅读数和去重标记。不能只取 `updated_at` 增量，不能简单相加两边的阅读数。
- 如果只是新站应用故障，优先评估保留新库数据并修复或回退兼容应用版本。确需把新数据带回旧环境时，先在隔离副本上按差异核对父子关系、删除影响、版本和用户归属。遇到双边写入或无法安全合并的变化，提交影响与选择，由用户决定保留策略。
- 恢复方向确定后，在服务器逐步执行获准的数据修复，重新完成结构、全字段、关系和应用核对。只有确认恢复目标包含应保留的写入后，才允许其接收流量。没有默认授权丢弃新站数据。

### 11.5 现场交付记录

下列为待填记录，不代表已经完成迁移。记录放在受控环境，向项目提供脱敏结果。

| 记录项 | 完成后应能回答 |
| --- | --- |
| 位置与版本 | 哪个源库、哪个 schema、哪一版旧服务迁到了哪个目标，哪一版 Blog 与 RSC 正在提供服务 |
| 时间 | 停写、快照、导入提交、切流、首次允许写入和观察结束各是什么时间，实际不可用多久 |
| 备份 | 哪个归档对应本次正式快照，校验是否通过，在哪里验证过恢复，旧版本怎样回退 |
| 数据 | 9 张表各自源行数、导入行数、目标行数、全列核对、6 项孤儿检查、用户匹配和版本补值分别是什么结果 |
| 业务 | 哪些页面、角色、旧链接和互动已验证，有哪些媒体依赖或历史数据例外 |
| 决策 | 最终是继续新站、回退还是保持隔离，当前唯一写入端是哪一侧，还有哪些风险未消除 |

## 12 实施与验收

### 12.1 建议实施顺序

| 阶段 | 工作 | 完成依据 |
| --- | --- | --- |
| 1. 对齐现有入口 | 明确第 13 节中直接影响实现的路径、权限、可信来源、正文传输和元信息问题 | 有确认的页面/API 对照，能说明旧链接和大正文如何处理 |
| 2. Blog 领域 | 用旧结构和行为建立失败用例，再实现实体、查询、写事务、审查、身份投影和统计 | 独立验证草稿隔离、状态转换、版本、关系、并发互动与事务回滚 |
| 3. 内置 Lines | 完成 7 类页面、共享框架、搜索、评论与点赞，复用现有前台导航 | 通过真实 Gateway 浏览器验证桌面、移动、直达、跳转、错误和可访问性 |
| 4. 新增管理端 | 发布后台导航，完成管理页面、管理读写、服务端判权和外壳渲染 | 40 项操作逐项有可用入口，权限失效和失败重试可验证 |
| 5. 集成与交付 | 验证 Ainess 注册、配置、构建发布、服务启动、取消与停机清理。未接入系统均不影响业务 | 通过真实公开入口和构建产物验证，检查无 Gateway、Admin 专用业务改动 |
| 6. 服务器演练 | 由 Codex 在服务器按第 9 至 11 节完成隔离演练，记录时间、数据差异和恢复结果 | 备份可恢复、账目一致、支持在计划窗口内执行或已有明确调整意见 |
| 7. 正式迁库与切换 | 在确定的窗口内由 Codex 登录服务器执行停写、迁库、核验、切换、观察与回退准备 | 提供脱敏现场记录和实际结果。仅完成代码或文档不能标记迁库完成 |

### 12.2 用例清单

以下为验收清单，实际执行情况见第 12.3 节。涉及写操作、破坏性场景和回退演练时使用专用测试库或隔离副本。

| 编号 | 场景与操作 | 预期结果 |
| --- | --- | --- |
| F01 | 准备 11 篇已发布文章、草稿和归档文章，翻首页两页 | 第一页 10 篇，第一篇只出现一次，第二页 1 篇，侧栏最新项稳定，无非公开内容 |
| F02 | 同一分类或标签放 10 篇文章，另有空分类与不存在的 slug | 分页为 9 和 1，数量正确。存在但空与资源不存在有不同呈现 |
| F03 | 同发布时间文章前后翻页，叠加分类、标签筛选 | 按 ID 稳定排序，无重复或遗漏。上下篇及相关文章不含当前或隐藏文章 |
| F04 | 设置 4 种位置，调整排序，撤下侧栏第一项，再归档页面 | 两区匹配正确，空位置已发布可直达，首项和默认简介切换正确 |
| F05 | 测试 UTC 月边界、跨年、空月份、逆序区间、非法页码和末页 | 全站月份统计与当前筛选分页独立，链接状态和页面错误符合第 3 节 |
| F06 | 文章含重复标题、代码围栏、旧 H1、表格、外链、图、无标题正文 | 目录与正文锚点对应，代码不入目录，无标题默认发现。原始 HTML 不执行，移动布局可阅读 |
| F07 | 连续输入、关闭再打开搜索，慢响应倒序到达，查询通配字符 | 保留防抖和取消，旧响应不覆盖新结果，键盘可操作，失败、无结果和加载态可区分 |
| F08 | 检查友链启停、无 Logo、站内链接、旧域名资源、分享和缺失页 | 展示与跳转正确。已知断链登记。缺失页不暴露草稿元信息，不依赖 Sitemap |
| I01 | 以匿名、用户甲、用户乙、身份不可用访问同一文章 | 仅本人可见自己的待审评论，拒绝记录不显示，匿名和不可用状态不能写入 |
| I02 | 提交边界长度评论、连续点击、切换顺序并模拟加载失败 | 输入、游标、顺序和去重符合第 4 节。公开结果无原始 IP 或 UA |
| I03 | 并发设置点赞、重复取消、同时归档文章 | 复合键无重复，数量与实际记录相符，文章隐藏后不能继续点赞或评论 |
| I04 | 纯读取、HEAD、详情并发访问、24 小时整与刚过边界、不同主体 | 纯读取不计数，窗口内只加一次，刚过窗口可再计，编辑时间和版本不变 |
| I05 | Redis 未命中、异常、错误值、冷启动后访问迁来的近期标记 | PostgreSQL 兜住重复计数，缓存故障不能抹掉已迁入的阅读状态 |
| A01 | 管理员登录后验证侧栏、直达、刷新、返回和未发布路径 | 已发布页面匹配，后台地址不丢失，未发布路径不可借父路径进入 |
| A02 | 匿名、普通用户、已撤权或禁用用户直达管理页面和管理 API | 每个入口重新校验，失败不写库。退出取消不撤销，确认后会话失效 |
| A03 | 文章新建、检查、发布、编辑、归档、重发和删除 | 阻断项不能发布，建议不阻断。重发沿用原发布时间。删除已发布内容被拒绝 |
| A04 | 页面从草稿归档、首次发布、再次归档和重发 | 允许已归档且发布时间为空。重发改成当次时间，位置与排序保留 |
| A05 | 删除有草稿的分类、删除被引用的标签、删除已归档文章 | 拒绝删除有文章的分类。标签删除只清关联，文章删除按第 8 节级联 |
| A06 | 对待审评论新增、修改、重复提交及清除回复，随后通过、拒绝、删除 | 回复和时间成对，重复不推进版本，回复不替代审核。最新评论同步变化 |
| A07 | 重复名称、slug、URL、重复标签 ID、超长输入以及分页中删除游标行 | 输入和业务冲突可区分，不留下半次提交，失败时编辑内容可恢复 |
| A08 | 无改动保存文章和独立页，关联标签顺序改变但集合相同 | 依据旧变更判定处理，不制造虚假的编辑时间和版本 |
| T01 | 约 64 KiB 边界、中文和接近 100 万字符的正文，执行写入、读取、编辑、检查、发布和预览 | 正文逐字一致，管理回填和公开阅读完整。错误不会截断或留下部分内容 |
| T02 | 检查大列表、评论及正文 API 响应，取消 Flight 或超时中断写响应 | 请求和响应双向大小限制都已验证。取消关闭流，结果不明时先重读 |
| T03 | 新旧构建并存、重启、导航快照重放和冲突、后台撤回 | 资源可按版本读取，不重复菜单，旧修订号不能覆盖新快照，卸载后无残留资源 |
| T04 | 不启动独立主题、MCP、媒体、事件中心和 Sitemap，验证公开与后台完整流程 | 暂缓依赖全部缺席仍能正常使用本期功能 |
| D01 | 旧表缺版本、部分为空和已有高版本三组样本 | 仅补缺失值，原有正版本不变，旧库保持原状 |
| D02 | 导入含多行 Markdown、表情、反斜线、空值、微秒时间、停用记录和复合键的数据 | 9 表全列回读一致，6 条关系零孤儿。草稿、拒绝记录和历史标记保留 |
| D03 | 模拟 UUID 不匹配、重复组合键、目标非空与导入中断 | 能报告差异并停止，未提交导入可回滚，不跳行、不误关联、不覆盖 |
| D04 | 分别演练新站开放写入前和产生新评论、取消点赞、计数变化后的回退 | 前者可恢复旧站，后者保全现场并按三方差异处理，避免丢写 |

### 12.3 验证依据与当前进度

- 行为变更按项目指引先写失败用例，再做实现。服务端测试放在所属包 `test/`，用 `node:test` 通过构建后的公开入口验证。数据库行为以真实隔离 PostgreSQL 验证，缓存装配或命令涉及集群时用实际 Redis Cluster 验证。
- 从工作区根目录运行 `pnpm test`，覆盖 lint、build、typecheck 和各包测试。另核对实际 Registry、配置、Gateway、Admin 分发、RSC 发布和浏览器流程。包级通过不能代替部署产物与入口验证。
- 每轮自检分别看领域职责、实现与协议复用、依赖方向、正常和失败路径、数据一致性。修复后重跑相关完整范围，记录未执行项及影响。
- **已核对清单。** 用旧站路由、消息目录和实体定义逐项核对 7 类页面、17 项公开操作、40 项内容管理操作，以及 9 张表的 69 列、默认与可空规则、索引、检查约束、外键和导入列顺序。
- **已验证手册示例。** 在本机隔离的 PostgreSQL 18.2 临时实例使用合成数据，每张表 1 行。验证了文中查询、9 表选择性备份与恢复、空目标按依赖顺序 `\copy`、回滚和回读。6 条外键检查均无孤儿，源与目标的数据导出内容一致。含中文、表情、换行、反斜线和微秒时间的文章按相同 UTC 设置重新导出后，文件逐字节一致。
- **本地服务联调。** 在隔离 PostgreSQL、Redis 和真实 Registry、配置中心、Gateway、Home、Admin、授权中心与用户中心下验证公开阅读、草稿隐藏、五个后台入口、文章内添加标签、权限、独立页面发布、搜索、评论与点赞。使用 Chrome 验证桌面导航、窄屏阅读、编辑回填、预览和取消确认。测试包含 100 万字符正文写入、检查、更新、发布与回读，以及超限拒绝和评论分批返回。Redis 三主节点集群下单独验证了领域读写与阅读去重。可复现用例见 [Blog 测试](../packages/blog-server/test/)。
- **尚未验证生产环境。** 本地测试仅覆盖可复现的用例，不能代替现场迁库、切换与回退演练。服务器实际数据量、账号一致性、结构差异、可用窗口、现场备份恢复和正式迁库结果均待实查。

## 13 已确认方案与现场事项

| 事项 | 新站实施方式 |
| --- | --- |
| 公开首页与服务名 | `@9z/blog-server` 注册为 `blog`。首页 `/blog/home`，不新增裸 `/blog` 或 `/blog/index` 别名 |
| 动态路由 | 首页、归档和友链走具名页面。Blog 的 `scopePage` 只解析 `posts`、`categories`、`tags`、`pages` 下的一段合法 slug |
| 后台路径 | `/control/blog/manage/{posts,pages,categories,comments,friend-links}`。编辑使用同页 `?id=`，不会占用公开文章 slug |
| 浏览器操作 | `/-/blog/search`、`/-/blog/comments`、`/-/blog/likes` 及 `/-/blog/manage/{资源}/{动作}`。按 HTTP 状态映射错误，不额外兼容旧 JSON 客户端 |
| 超长正文传输 | 正文由 Gateway 本机暂存后随 Micro 客户端流提交，管理编辑和大列表走 Flight。Gateway 的全站首屏内联 Flight 上限固定为 16 MiB，无新增配置项。普通 RPC 和 HTTP 请求限制保持原值 |
| 可信来源与会话 | 使用项目同源检查，两种来源头均缺失时允许。缺少可信客户端地址时跳过匿名计数，新评论地址及地区留空。不信任自报 IP |
| 站点信息 | 站名和页脚取自 Home。文章输出分享信息、发布时间、修改时间和安全转义的结构化数据 |

下列事项仍需在正式部署或迁库前确认。

| 事项 | 已知事实与影响 | 现场核对 |
| --- | --- | --- |
| 站点来源与缺少的展示信息 | 规范链接需要可信的公开域名，旧站还使用标志、简介、版权及备案等配置 | 核对部署来源、缺失字段及外部资源地址后接入 |
| 老账号、图片和历史链接 | 两套用户系统结构不同，资源 URL 仍可能依赖旧站。仅复制表不能保证账号一致或旧资源可达 | 核对身份映射、旧资源可用时长和旧链接影响。用户数据迁移、媒体搬迁与自动批量改写均未纳入 Blog 搬库 |
| 服务器与切换窗口 | 生产主机、目标库 schema、已有数据、备份能力和全量耗时尚未实查 | 后续由 Codex 在服务器先只读确认再演练。根据实际结果确定维护窗口、回退目标、正式分发和保留期限 |

**完成标准。** 新站应能独立运行内置 Lines 的博客，通过现有 Gateway 访问，后台导航及对应管理页面完整可用，暂缓系统不影响读写。数据阶段须另有服务器实际操作记录，能证明旧库应迁数据完整进入新库、账号对应正确、公开可见性不变，并有可执行的回退路径。
