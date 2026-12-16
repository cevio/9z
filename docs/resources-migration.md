# 资源目录迁移方案与服务器迁库手册

保留访客通过栏目链接查找资源、搜索、浏览分类和选择外部入口的完整体验。原本依靠 MCP 的目录维护操作由资源服务提供新的后台导航、页面和 Web 读写能力。迁移对象是目录及有序链接，外部站点和文件仍由原提供方管理。

| 用途 | 章节 |
| --- | --- |
| 服务范围和前台行为 | [范围与依据](#1-范围与依据) · [访客页面](#2-访客页面) |
| 字段、查询和写入约束 | [业务规则](#3-业务规则) · [后台功能](#4-后台功能) |
| 如何接入本项目 | [接入与差异](#5-接入与差异) |
| 数据库和现场执行 | [数据库字典](#6-数据库字典) · [服务器迁库](#7-服务器迁库) · [切换与回滚](#8-切换与回滚) |
| 逐项验收 | [验收清单](#9-验收清单) |

## 1 范围与依据

旧 `www.zlooks.cn@5e27199` 的 `packages/resources-server` 同时使用三个不同标识。微服务为 `cn.zlooks.resources.server`，网页前缀为单数 `resource`，MCP Provider 为 `navigation`。最后一个名字和新站 Admin、Home 的导航协议无关。新 `personal-website@8dd7b22` 尚无资源服务，下文明确区分旧事实与新增设计。

| 旧项目路径，均相对 `packages/resources-server/` | 依据 |
| --- | --- |
| `hile-rsc.json`、`src/plugin/page.tsx`、`src/services/initial-renderer.ts` | 两类公开页面、首屏、元信息与失败状态 |
| `src/plugin/resources-app.tsx`、`resource-cover.tsx`、`resources.css` | 横幅、分类、搜索、卡片、分页、封面失败和多入口弹窗 |
| `src/domain/schema.ts`、`identity.ts`、`paths.ts`、`public-state.ts`、`theme.ts` | 输入边界、默认值、路径、页面状态、颜色 |
| `src/domain/micro-contract.ts`、`src/messages/`、`src/models/` | 18 项操作，含 2 个公开查询、15 个管理操作和 1 个维护引导 |
| `src/persistence/entities.ts`、`ownership.ts`、`projections.ts`、`public-queries.ts` | 3 表 33 列、真实父级、锁、排序、查询和结果投影 |
| `src/mcp/provider.ts`、`src/domain/maintenance-guide.ts`、`test/` | 旧工具与内容管理动作的对应关系、局部更新和权限用例 |

### 1.1 本期处理

- 迁移栏目 `Project` → 分类 `Category` → 资源 `Resource/Entry` 三层数据。公开浏览无需 Web 登录或管理权限。保留海报和文字两种模式、主题色、可定制横幅、预览数、搜索、排序、启停、多入口外链和元信息。
- 新增资源服务自己的后台导航、3 类管理页面、详情和表单、公开预览入口、操作反馈及读写权限。只由资源服务实现业务逻辑，复用本项目已有通用协议。
- 数据阶段保留启用、停用和隐藏在停用父级下的全部记录。后续由 Codex 登录服务器分步迁入新 PostgreSQL。无专用脚本、导入按钮或自动跨库同步。
- 按[博客迁移范围](blog-migration.md)暂缓 MCP、事件中心和 Sitemap。旧工具配置、动态 Resources 和 Prompt 不接入。既有链接保留，不开发资源文件上传、公开图床、媒体选择器或抓取代理。
- 旧站没有公开的栏目总目录、Explore、独立资源详情页、站内下载、收藏记录或访客管理接口。旧“发现与收藏”文案不能推导出收藏数据表。前台入口仍以具体栏目链接为准。

## 2 访客页面

### 2.1 路由和查询

| 旧站示例 | 读取范围 | 返回及页面 |
| --- | --- | --- |
| `/resource/edu` | 按栏目 slug 读取已启用栏目及其已启用分类 | 展示横幅、分类入口、各分类的前 N 条和总数 |
| `/resource/edu?q=课程` | 在整个栏目中按标题或说明搜索 | 保留每个分类的预览限制，按分类顺序合并命中项，提供超出预览部分的分类链接 |
| `/resource/edu/science?page=2&size=20` | 指定栏目下按分类 slug 读取 | 分类列表、同栏目其他可用分类、当前位置、总数和分页 |
| `/resource/edu/science?page=1&size=6&q=课程` | 限定该分类的匹配结果 | 分页及改变每页条数时保留关键词 |

旧页面清单只有 `/resource/{project}` 与 `/resource/{project}/{category}`。搜索形成页面状态，没有单独的搜索页面或浏览器 JSON 查询路由。

| 参数 | 原规则 | 异常表现 |
| --- | --- | --- |
| `project`、`category` | 各 1 至 80 字符，`^[a-z0-9]+(?:-[a-z0-9]+)*$` | 按 slug 检索，不按数据库主键检索。大写、重复连字符、目标缺失或未启用均进入缺失态 |
| `q` | 去首尾空白后最多 80 字符，默认空字符串。前台提交前截取到 80 | 手工输入超限或重复参数导致数组时，按旧页面解析进入缺失态 |
| `page` | 分类页默认 1，整数 1 至 10000 | 显式值仅接收首位非零的十进制正数字符串，不接收 0、负数、小数、前导零和重复值 |
| `size` | 分类页默认 20，整数 1 至 100 | 输入格式和边界同样校验。界面选项是 6、12、18 加当前值，排序去重，并非只有三种合法值 |

合法页码超出实际内容末页时查询返回空列表和真实总数，不能与无效分类混为一谈。栏目页只取 `q`。旧项目的默认值及解析规则用于回归，不擅自扩大新站输入范围。

### 2.2 栏目首页

1. 旧页头显示“ZLOOKS 资源”品牌链接、搜索框和桌面端提示文字。品牌链接返回当前栏目，栏目名用于页面标题和分类面包屑。分类导航独立放在横幅下方，无横幅时仍显示。浅色页面不随系统切为深色。切换栏目不能残留上一个项目的颜色或选中弹窗。
2. 只有无搜索条件的栏目首页显示横幅。优先使用 `headline`、`description`、`actionLabel`。旧默认分别为“好资源，慢慢挑。”“发现值得收藏的好内容，按自己的节奏慢慢挑。”和“去看看”。有中文逗号时保留分段呈现。按钮定位到 `#categories`。
3. 图片模式横幅分别取第 1、3、4 个分类的第一条资源，再过滤掉没有封面的项。保持错落叠放，每张海报与对应资源卡复用同一入口操作。无对应项时不编造海报。文字模式不显示海报堆叠。
4. 分类导航含“全部”和各个启用分类。下方按分类分节显示名称、说明及对应内容。每节取本栏目的 `previewLimit` 条，只有实际总数超过当前预览数时显示“更多”。启用但无资源的分类可显示空态。
5. 无分类显示整理中提示。页脚说明资源由发布者提供并可回到顶部。小屏保留搜索、分类、卡片和入口操作，长标题与说明不会撑破布局。

旧 `src/domain/theme.ts` 会将主色转为线性 RGB，以相对亮度 0.179 为黑白字判断阈值。若原色配白字不够清晰，主按钮底色从原色按 5% 步进加深至适合白字。横幅、选中、图标背景分别把原色按 12%、12.5%、9% 混入 `#feffff`、`#fffcff`、`#fffeff`。这些是访客页的旧颜色对照值，不能将派生色写回 `theme_color`。

### 2.3 分类页与搜索

- 分类页展示栏目面包屑、分类名和说明、总数、返回栏目、全部可用分类、当前分类高亮、结果与分页。普通分类按钮按默认条件进入相应页面。
- 顶部搜索框在分类页提交也会回到**当前栏目搜索**。若要查看某分类下该关键词的全部结果，使用搜索页的分类结果链接。翻页保留当前 `size` 和 `q`，改变条数回第 1 页，清除搜索回栏目。
- 标题和说明执行不区分大小写的包含匹配。转义反斜线、`%`、`_` 等 SQL 模式字符，按用户字面条件匹配。旧逻辑不搜入口地址、入口说明、角标或分类名。
- 栏目搜索仍按分类预览，不将所有条目一次性取回。每个分组的 `total` 为该分类所有匹配资源数。结果页面合并显示各组预览，另列出超过预览数的分类及其真实匹配总数。不再展示默认横幅。
- 初始加载走服务端数据，路由变化同步输入并清空旧弹窗。返回、刷新、页面前进后退和链接分享能还原参数。服务失败提供重试或刷新提示，取消导航不得把旧结果写回。

### 2.4 卡片与外链

| 场景 | 保留行为 | 边界 |
| --- | --- | --- |
| `supportsImages=true` | 海报下方显示标题，说明预留两行，保留角标、获取动作。封面与操作入口一致 | 封面为空或加载失败时使用同尺寸占位。切换记录后重新判断加载状态 |
| `supportsImages=false` | 统一文字卡，保留标题、可用说明、入口名称或数量、直接打开或选择入口 | 不请求该模式下无需展示的封面。不能因切换模式清除数据库地址 |
| 单入口 | 点击直接在新窗口打开，`rel="noopener noreferrer"` | 直接使用保存的目标，不能先打开不存在的资源详情页 |
| 多入口 | 弹窗展示资源名称、说明、所属分类、角标及有序入口。图片模式显示封面或占位，文字模式显示链接图标 | 每项名称、可选说明和独立外链。关闭不跳转。切页重置旧选择 |
| 键盘及窄屏 | 搜索可回车，图片操作有可访问名称，弹窗焦点可进出，入口可滚动 | 保留默认、聚焦、禁用和失败反馈。移动端无仅悬停可达的主要操作 |

### 2.5 元信息

栏目标题用栏目名，分类标题组合分类名和栏目名。描述优先分类说明、再栏目说明、再旧通用文案。栏目规范地址不带搜索词，分类规范地址保留 `page` 和 `size` 并去掉 `q`。无搜索为 `index, follow`，有搜索为 `noindex, follow`，缺失页为 `noindex, nofollow`。保留网站类型 Open Graph。服务不可用时不把正常内容永久标成不存在。元信息与正文要执行同样的启用判断。

旧站 `src/services/initial-renderer.ts` 的正文和元信息入口可以分别触发公开查询。每次查询内部使用一个一致快照，两次调用之间可能发生启停或更新。新站需从最终 HTML 复核标题、描述、规范地址和 robots。现有页面协议首帧只有可选标题等页面信息，其他元信息需从实际页面输出核实，不能把旧插件的元信息钩子当成新站已注册的方法。

## 3 业务规则

### 3.1 创建与局部更新

| 对象 | 创建必填 | 省略时的业务默认 | 更新与父级 |
| --- | --- | --- | --- |
| 栏目 | `slug, name, supportsImages, themeColor` | 说明空串，横幅标题和按钮 `null`，预览 6，启用，排序 0 | 按 `id` 修改指定字段。切换图片模式只改变呈现 |
| 分类 | `projectId, slug, name` | 说明空串，启用，排序 0 | 按 `projectId, id` 验证所属。旧操作没有跨栏目移动分类 |
| 资源 | `projectId, categoryId, title, links` | 说明空串，封面和角标 `null`，启用，排序 0 | 按 `projectId, id` 读取真实分类。可改到同一栏目内另一分类，禁止跨栏目冒用 ID |

1. 对象 UUID 统一校验，旧输入归一为小写。显示名去首尾空白后 1 至 80 个字符。资源标题 1 至 160。说明最多 1000，可为空串，不能传 `null`。
2. 栏目 slug 全局唯一，分类 slug 在栏目内唯一。不同栏目可有同名分类路径。资源没有 slug。修改上层 slug 会影响下游分享链接，提交前展示影响。
3. `sortOrder` 为 -1,000,000 至 1,000,000 整数。`themeColor` 必须是 `#` 加六位十六进制，写入按旧规则转小写。`previewLimit` 为 1 至 12。每栏目最多 64 个分类，停用分类也计数。
4. `headline` 最多 100，`actionLabel` 最多 20，`badge` 最多 32。可空字段的“未提供”“明确传空”和“有效新值”分别表示保留、清除与替换。仅提供定位 ID 不构成有效更新。不能用表单默认值覆盖未编辑字段。
5. `links` 为有序 JSONB 数组，1 至 8 项。每项严格为 `label`（去空白后 1 至 40）、`url`、可省略的 `description`（去空白后最多 160）。第 1 项为主入口。写入 `links` 替换整个数组，调整顺序或删除一项时必须提交完整保留列表。
6. `coverUrl` 和每个入口 URL 最长 2048，旧规则只允许无嵌入式用户名和密码的 HTTP(S) 地址。封面还可为 `null`。不能把博客允许的站内相对路径规则直接用于资源字段。

### 3.2 可见性、排序与事务

| 栏目 | 分类 | 资源 | 公开结果 |
| --- | --- | --- | --- |
| 停用 | 任意 | 任意 | 栏目和分类直达均不可见，不能通过搜索或元信息查到子项 |
| 启用 | 停用 | 任意 | 栏目仍可读，导航、预览和搜索均不含该分类，分类直达缺失 |
| 启用 | 启用 | 停用 | 分类保留，该项不计数、不展示 |
| 启用 | 启用 | 启用 | 正常参与预览、搜索、分页和计数 |

- 三层统一按 `sort_order ASC, created_at DESC, id ASC`。旧分页按偏移量实时读取，不保证不同请求之间有同一快照。每次 `public/project` 或 `public/category` 操作使用 `REPEATABLE READ` 保证本次栏目、分类、资源及数量来自同一视图。旧栏目查询每批处理 8 个分类，分批仍须保留全局顺序。
- 先验证真实父级，不能把 `projectId` 当权限证明。已有栏目下的写事务先锁定所属栏目，新增分类时在锁内核对 64 的总量，移动资源时核对旧归属和目标分类。防止并发新增突破上限及并发删除留下孤儿。
- 删除栏目时任何子分类都会阻止删除。删除分类时任何资源都会阻止删除，含停用记录。资源删除为永久删除。若只需撤下展示，应使用停用。重新启用父级不会改写子项自己的开关。
- 重复 slug、外键冲突、数量上限、权限不足、对象缺失和服务故障应分别可识别。旧错误语义为 `CONFLICT`、`LIMIT_REACHED`、`FORBIDDEN`、`NOT_FOUND`、`UNAVAILABLE`。超时、断网或取消后先重新查证，不能自动再建一份。

## 4 后台功能

### 4.1 操作对照

旧项目只用 MCP 维护，前台不需要资源管理权限。下表用原 `messages/` 相对名核对功能。旧 `resources:read` 和 `resources:write` 是独立的服务级权限，管理范围覆盖所有栏目，维护引导要求同时具备两者。新站不接入旧 MCP 授权，不能把外部请求内自报的 `actor` 或 `scopes` 当作本项目权限。

| 旧操作 | 输入或范围 | 新站落点及结果 |
| --- | --- | --- |
| `public/project` | 栏目 slug 与关键词 | 访客栏目页，返回栏目、查询与分组预览 |
| `public/category` | 栏目、分类 slug 和查询分页 | 访客分类页，返回全部可用分类、当前分类、条目和总数 |
| `projects/list` | `page, size` | 后台栏目列表，含停用项目 |
| `projects/read` | `id` | 返回栏目字段。后台按当前 slug 和核准的页面路径生成公开链接，停用时不承诺可访问 |
| `projects/create` | 栏目创建输入 | 创建并返回新 UUID 和实际保存值 |
| `projects/update` | `id` 加指定变更 | 修改文案、路径、展示、排序或启停，未改字段保留 |
| `projects/delete` | `id` | 仅空栏目可永久删除 |
| `categories/list` | `projectId, page, size` | 当前栏目全部分类的分页 |
| `categories/read` | `projectId, id` | 校验父级并回填 |
| `categories/create` | 栏目与分类创建字段 | 锁内检查总数和路径唯一性 |
| `categories/update` | `projectId, id` 加指定变更 | 修改分类，不改变栏目 |
| `categories/delete` | `projectId, id` | 仅空分类可删除 |
| `entries/list` | `projectId`，可选 `categoryId, query, page, size` | 按真实父级列出资源，含停用资源 |
| `entries/read` | `projectId, id` | 回填完整入口、封面与当前分类 |
| `entries/create` | 栏目、分类及创建字段 | 保存后返回资源和有序入口 |
| `entries/update` | `projectId, id` 加指定变更 | 局部修改、栏目内换分类或整体替换入口 |
| `entries/delete` | `projectId, id` | 只删除选中资源，外链目标不变 |
| `maintenance/guide` | 旧维护引导 | 暂缓 MCP 引导工具、Prompt 及动态 Resources。保留先读取、只改指定字段、核对链接、删除前说明影响、写后回读的管理体验 |

管理列表默认第 1 页、20 条，每页 1 至 100 条，最多第 10000 页。返回 `items, total, page, size`。旧 MCP 共有 15 个目录操作和一个无写入引导，不能把引导漏算或当成新建内容动作。启用、停用和移动使用现有更新语义。

旧消息以 `{ ok: true, value }` 或 `{ ok: false, error }` 表达操作结果。创建、读取、更新返回对应对象，删除返回 `{ id, deleted: true }`。资源对象保存 `categoryId`，管理输入的 `projectId` 用于核实所属栏目。公开栏目返回 `project, query, sections`，每组为 `category, items, total`。公开分类返回 `project, category, categories, query, items, total, page, size`。页面查询键 `q` 在入口转换为业务参数 `query`。

### 4.2 新增页面的具体职责

**栏目管理。** 显示名称、slug、主题色、图片开关、预览数、顺序与状态。支持新建、详情回填、编辑、启停、打开已启用栏目、进入分类或资源管理、确认删除。显示最终 URL。切换模式或停用时说明会影响整个下级目录，已有封面引用保留。

**分类管理。** 当前栏目必须明确，选择其他栏目时重置分类、页码和旧详情。显示分类名、路径、说明、顺序、启用状态及所属栏目。能进入相应资源列表、创建、修改、排序、启停和删除。到达上限时说明停用仍计数，非空删除冲突提供返回管理子项的路径。

**资源管理。** 支持按栏目、可选分类和关键词查找，显示标题、封面或占位、角标、入口数、状态、排序。提供新增、详情、编辑、同栏目换分类、启停和永久删除。编辑入口逐项显示名称、地址、说明，可增删和调整先后。提交前预览完整列表及主入口。资源处于文字模式时仍能保留原封面。

**共用交互。** 初始读取、无数据、无命中、提交防重、字段错误、冲突、身份失效、取消、请求失败和重新读取都要有可靠状态。写入失败保留输入。字段冲突回读后再决定变更。删除显示对象及父层信息，取消不请求。旧表没有版本字段，不能擅自加版本参数或承诺检测所有并发覆盖。

### 4.3 一次维护如何验证成功

| 维护动作 | 操作前 | 写后核对 |
| --- | --- | --- |
| 创建 | 核对所属栏目、分类、必填字段、展示模式、同级路径和入口顺序 | 用返回的 ID 读取详情，检查列表、公开入口和停用时不可见。响应丢失先查询现状，避免重复创建 |
| 修改 | 按真实父级和 ID 读取，明确本次改动。修改 `links` 时展示完整保留项 | 重读同一对象，确认指定值、未动字段、主入口、排序及上级路径。调整主题只影响相应栏目 |
| 换分类 | 核对旧分类和新分类都属于当前栏目 | 两个分类的列表、可见总数、预览与搜索相应变化。资源 ID 不变，其他栏目不受影响 |
| 启停 | 先显示受影响的层级，确认子项自身状态 | 后台仍能读详情。前台栏目、分类直达、关键词、数量和元信息一致 |
| 永久删除 | 显示目标和真实父级，显示是否存在阻止删除的子记录 | 同一归属下详情明确不存在、列表无该 ID。无权、故障和查错父级均不能证明删除成功 |

## 5 接入与差异

1. 遵循[项目指引](../AGENTS.md)。资源服务持有 Controller、Model、实体、页面、错误和测试。服务内复用业务操作。Controller 提取会话与输入，Model 执行资源授权、真实父级、启用条件和事务。新站通过 [HOM 与页面协议](../packages/gateway-shared/README.md) 接入，普通内部调用不暴露为公开 API。
2. 由资源服务向 [Admin](../packages/admin-shared/README.md) 发布导航快照，建议一级“资源管理”，子项为栏目、分类和资源。实际 ID、顺序、路径待确认。路径用相对地址，Admin 精确检查已发布路径。列表内编辑或另发深链接需先决定。不能占用真实栏目、分类的有效 slug。
3. 后台页面与管理 API 从[授权中心](../packages/auth-center-server/README.md)的 `identity` 取得登录身份，按[用户中心](../packages/user-center-shared/README.md)的 `getUserAdminStatus()` 确认当前管理员状态。写操作走站内同源校验。Admin 的菜单可见性不代替资源服务的 Model 判权。无权限不能看到停用数据。旧 scope 不直接搬成 Web 身份。
4. 使用 [ControlShell](../packages/admin-server/README.md) 与[共享 UI](../packages/ui-shared/README.md)，由资源服务独立返回 Flight、构建并[发布自己的资源](../packages/rsc-shared/README.md)。旧固定浅色和栏目主题只作用于访客页面，不能污染控制台。
5. 旧前台导航清单为空，资源依靠具体栏目链接进入。若需要向首页发布哪个栏目，需先明确选择和顺序。暂不新增公开总目录。
6. **路由约束。** 当前[页面作用域](../packages/page-routing-shared/src/index.ts)要求剩余路径至少两段。`/resource/edu/science` 有机会通过作用域处理，`/resource/edu` 只有一个动态段，不能假设作用域可直接接住。可评估具名页面加输入或核准的旧链接衔接方案。需实测单段、双段、查询串、历史域名和后台路径，不在 Gateway 硬编码资源数据。
7. **传输约束。** HTTP JSON 请求体默认上限 65,524 字节。当前 RPC 单帧正文上限为 65,536 字节，方法请求从中扣除 1 字节及方法名长度，响应也要计算完整封装。页面 Flight 可以分帧，当前工作区 `packages/gateway-server/src/views/rsc-host.ts` 另将首屏原始内联 Flight 总量设为 16 MiB。部署时应复核实际版本。三种限制分别验收。
8. **发布与撤回。** 使用 `registerAdminNavigation()` 向 `navigation.publish` 发布服务完整快照。一级分组有非空 `children`，同一快照所有 ID 唯一。经 `/control/{namespace}/{...paths}` 只进入已发布的路径。相同修订号只重放相同内容，菜单变化或撤回用更高修订号。撤回后台导航不改变访客栏目的启用状态。

**大栏目实测样本。** 使用旧 `publicProjectSchema` 验证 64 个分类、每分类 12 条预览、每条 8 个长入口。入口 URL 和封面各 2048 个 ASCII 字符，标题与说明用中文填到字段上限，一份通过校验的结果序列化成 UTF-8 JSON 后为 21,175,099 字节。此数只表示这份合成样本的 JSON 大小，实际 Flight 取决于渲染与传给客户端的字段。若直接传完整对象，不能假定首屏可容纳。应分别核对直达、刷新、站内导航、分类页、管理列表和详情。页面可评估服务端按展示需要取数，不能用省略入口或调低合法上限解决。

## 6 数据库字典

3 个单列 UUID 主键，1 个栏目 slug 单列唯一、1 个分类联合唯一、2 个普通索引、2 个 RESTRICT 外键。`—` 表示实体未声明默认。第 3 节的创建默认来自业务输入。资源行通过分类关联栏目，数据库没有单独的 `project_id` 资源列或入口子表。

### 6.1 `resource_projects`（13 列）

| 物理列 | 旧实体属性 | 类型 | 可空 | 实体默认或生成 | 约束与含义 |
| --- | --- | --- | --- | --- | --- |
| `id` | `id` | `uuid` | 否 | — | 主键，原记录 UUID |
| `slug` | `slug` | `varchar(80)` | 否 | — | 唯一，公开路径标识 |
| `name` | `name` | `varchar(80)` | 否 | — | 显示名称 |
| `description` | `description` | `varchar(1000)` | 否 | — | 说明，允许空字符串，不允许 NULL |
| `headline` | `headline` | `varchar(100)` | 是 | — | 栏目横幅标题 |
| `action_label` | `actionLabel` | `varchar(20)` | 是 | — | 横幅按钮文案 |
| `supports_images` | `supportsImages` | `boolean` | 否 | — | 栏目统一的海报或文字展示模式 |
| `theme_color` | `themeColor` | `varchar(7)` | 否 | — | 六位十六进制主题色，含前导 # |
| `preview_limit` | `previewLimit` | `integer` | 否 | — | 每个分类在栏目下的预览条数 |
| `enabled` | `enabled` | `boolean` | 否 | — | 该层启用状态，保留停用行 |
| `sort_order` | `sortOrder` | `integer` | 否 | — | 排序值，越小越靠前 |
| `created_at` | `createdAt` | `timestamptz` | 否 | — | 原始创建时刻 |
| `updated_at` | `updatedAt` | `timestamptz` | 否 | — | 上一次更新时刻 |

### 6.2 `resource_categories`（9 列）

| 物理列 | 旧实体属性 | 类型 | 可空 | 实体默认或生成 | 约束与含义 |
| --- | --- | --- | --- | --- | --- |
| `id` | `id` | `uuid` | 否 | — | 主键，原记录 UUID |
| `project_id` | `projectId` | `uuid` | 否 | — | 所属栏目 UUID |
| `slug` | `slug` | `varchar(80)` | 否 | — | 公开路径标识 |
| `name` | `name` | `varchar(80)` | 否 | — | 显示名称 |
| `description` | `description` | `varchar(1000)` | 否 | — | 说明，允许空字符串，不允许 NULL |
| `enabled` | `enabled` | `boolean` | 否 | — | 该层启用状态，保留停用行 |
| `sort_order` | `sortOrder` | `integer` | 否 | — | 排序值，越小越靠前 |
| `created_at` | `createdAt` | `timestamptz` | 否 | — | 原始创建时刻 |
| `updated_at` | `updatedAt` | `timestamptz` | 否 | — | 上一次更新时刻 |

- 联合唯一 `(project_id, slug)`。
- 普通索引 `(project_id, sort_order, created_at, id)`。
- 外键 `(project_id)` → `resource_projects(id)`，删除规则 `RESTRICT`。

### 6.3 `resource_entries`（11 列）

| 物理列 | 旧实体属性 | 类型 | 可空 | 实体默认或生成 | 约束与含义 |
| --- | --- | --- | --- | --- | --- |
| `id` | `id` | `uuid` | 否 | — | 主键，原记录 UUID |
| `category_id` | `categoryId` | `uuid` | 否 | — | 所属分类 UUID |
| `title` | `title` | `varchar(160)` | 否 | — | 资源标题 |
| `description` | `description` | `varchar(1000)` | 否 | — | 说明，允许空字符串，不允许 NULL |
| `cover_url` | `coverUrl` | `varchar(2048)` | 是 | — | 封面地址，切换文字模式不删除 |
| `badge` | `badge` | `varchar(32)` | 是 | — | 资源角标 |
| `links` | `links` | `jsonb` | 否 | — | 有序的 1 至 8 个入口对象 |
| `enabled` | `enabled` | `boolean` | 否 | — | 该层启用状态，保留停用行 |
| `sort_order` | `sortOrder` | `integer` | 否 | — | 排序值，越小越靠前 |
| `created_at` | `createdAt` | `timestamptz` | 否 | — | 原始创建时刻 |
| `updated_at` | `updatedAt` | `timestamptz` | 否 | — | 上一次更新时刻 |

- 普通索引 `(category_id, enabled, sort_order, created_at, id)`。
- 外键 `(category_id)` → `resource_categories(id)`，删除规则 `RESTRICT`。

## 7 服务器迁库

### 7.1 现场确认与备份

后续由 Codex 在用户指定的服务器逐步操作，使用现有 PostgreSQL 客户端。没有自动搬库程序，不在服务启动时连接旧库。以下为现场核对片段，`public` 仅为示例 schema。连接目标、账号、窗口和路径以现场为准。任何一步不符都先停止，不自动补造、丢弃或覆盖数据。

1. 在源、演练、正式目标三个环境分别用 `\conninfo` 确认数据库和角色，再核对应用实际使用的 schema、部署版本、PostgreSQL 版本、读写角色、编码、时区、排序规则和可用空间。源端用能完整读取指定表的只读权限。
2. 使用 `\d+` 和 `information_schema.columns` 逐列对实际表，核对索引、唯一约束、外键、触发器和是否有行级可见性限制。禁止将新服务连接旧库运行自动同步。目标按核准实体建表，先确认业务表为空，非空时先查来源和冲突。
3. 演练时在受限目录用同一次 `pg_dump` 自定义归档点名 3 张资源表。检查 `pg_restore --list` 并在隔离空库实际恢复，核对行数和样本。演练记录导出、传输、导入、校验及恢复耗时。不能把旧站整库回灌到共享目标。
4. 正式窗口停写旧 MCP 的全部写操作和其他维护入口，排空正在进行的新增、移动、修改与删除事务，再备份最终源数据和目标初始状态。正式迁入前新站后台不接受写入。旧站可在同一冻结基线上只读展示。若恢复过旧写入，重新取得正式快照。

### 7.2 正式搬运顺序

两端 `psql` 会话分别启用 `\set ON_ERROR_STOP on` 并核对连接。源端在同一会话中开启 `BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY`，逐表取精确行数、下节汇总和有序结果。目标端在传输校验通过后以 `BEGIN READ WRITE` 开启一个事务。两个会话都在各自事务内执行下列设置。换连接或提交后须重新设置，尤其注意相同时间点在不同时区的文本表示不同。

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
| 1 | `resource_projects` | `id, slug, name, description, headline, action_label, supports_images, theme_color, preview_limit, enabled, sort_order, created_at, updated_at` | `id` |
| 2 | `resource_categories` | `id, project_id, slug, name, description, enabled, sort_order, created_at, updated_at` | `id` |
| 3 | `resource_entries` | `id, category_id, title, description, cover_url, badge, links, enabled, sort_order, created_at, updated_at` | `id` |

- 逐表用 `psql` 的 `\copy (SELECT 明确列 FROM 已核实的表 ORDER BY 排序键) TO '受限文件' WITH (FORMAT text)` 导出。采用上表完整列序，保持 NULL、空文本、转义、换行与时间精度。每表检查 `COPY n`，全部完成后提交源只读事务。中途断开就重取全套一致快照。
- 在两端核对每份文件的字节数和 SHA-256。跨机使用受保护通道。目标按依赖顺序逐表 `\copy 表 (明确列) FROM '受限文件' WITH (FORMAT text)`。不得绕过外键、吞掉冲突或用业务接口逐行重建。
- 在目标同一事务执行汇总并重新导出到另一目录。按相同列和排序比较全部行，对获准转换单独保留源值与期望值的受限对照。对差异按完整主键定位源有目标无、目标多出和同键异值。无未解释差异才 `COMMIT`。错误时 `ROLLBACK`，提交响应丢失先新开会话读回实际结果。
- 迁库记录保留时间、版本、脱敏行数、异常类别、校验结论、回退点和当前唯一写入端。中间文件和备份按服务器数据保留要求处置。文档、代码、常规日志中不放访问凭证、原始记录或连接串。

### 7.3 结构、JSON 和公开结果对账

以下为两端只读检查示例。先核对行数、启用分组和真实父级，再核对入口数组、元素基本结构及每个栏目公开可见条目。数组长度合法时仍可能含有缺失地址或名称的对象。URL 合法性、长度、可选字段与原顺序还须按旧契约和下表复核。统计不能替代 33 列全量比较。

```sql
SELECT 'projects' AS kind, enabled, count(*) AS rows_total
FROM public.resource_projects GROUP BY enabled
UNION ALL SELECT 'categories', enabled, count(*) FROM public.resource_categories GROUP BY enabled
UNION ALL SELECT 'entries', enabled, count(*) FROM public.resource_entries GROUP BY enabled
ORDER BY 1, 2;

SELECT 'categories_without_project' AS issue, count(*) AS bad_rows
FROM public.resource_categories c LEFT JOIN public.resource_projects p ON p.id = c.project_id
WHERE p.id IS NULL
UNION ALL
SELECT 'entries_without_category', count(*)
FROM public.resource_entries e LEFT JOIN public.resource_categories c ON c.id = e.category_id
WHERE c.id IS NULL;

SELECT count(*) FILTER (WHERE CASE WHEN jsonb_typeof(links) = 'array'
                                  THEN jsonb_array_length(links) NOT BETWEEN 1 AND 8
                                  ELSE true END) AS invalid_links,
       count(cover_url) AS covers, count(badge) AS badges
FROM public.resource_entries;

SELECT count(*) AS links_total,
       count(*) FILTER (WHERE jsonb_typeof(link) IS DISTINCT FROM 'object'
                         OR jsonb_typeof(link->'label') IS DISTINCT FROM 'string'
                         OR btrim(link->>'label') = ''
                         OR jsonb_typeof(link->'url') IS DISTINCT FROM 'string'
                         OR btrim(link->>'url') = ''
                         OR (link ? 'description' AND jsonb_typeof(link->'description') <> 'string'))
         AS malformed_link_items
FROM public.resource_entries e
CROSS JOIN LATERAL jsonb_array_elements(
  CASE WHEN jsonb_typeof(e.links) = 'array' THEN e.links ELSE '[]'::jsonb END
) AS item(link);

SELECT p.id, p.supports_images, p.preview_limit,
       count(DISTINCT c.id) AS all_categories,
       count(DISTINCT c.id) FILTER (WHERE p.enabled AND c.enabled) AS visible_categories,
       count(e.id) FILTER (WHERE p.enabled AND c.enabled AND e.enabled) AS visible_entries
FROM public.resource_projects p
LEFT JOIN public.resource_categories c ON c.project_id = p.id
LEFT JOIN public.resource_entries e ON e.category_id = c.id
GROUP BY p.id, p.supports_images, p.preview_limit ORDER BY p.id;
```

| 维度 | 复核内容 | 异常处理 |
| --- | --- | --- |
| 路径 | 栏目 slug、栏目内分类 slug、禁用栏目、旧 URL 及跳转结果 | 路径碰撞和非法 slug 逐项核实，禁止自动改名 |
| 关系 | 两类孤儿数为零，各栏目全部分类不超过 64，含停用记录 | 有差异时先核实父级，不能随便创建兜底分类 |
| 样式 | 图片模式、主题色、横幅、按钮、角标、预览数 1 至 12、空字符串和 NULL 单独核对 | 老版本缺列须确认实际旧语义，不能用新建默认覆盖历史配置 |
| 入口 | 每项字段、数组长度、原顺序、主入口、备用入口、缺省说明、URL 中的查询串和片段 | 不能排序、去重、拆表重组或批量重写。合法性检查不主动请求外站 |
| 结果 | 同一排序值和时间下的 UUID 顺序，每分类预览的资源 ID 序列、关键词命中、分页总数 | 排查数据库排序规则、时区、父级状态和通配符处理 |
| 图片 | 所有封面 URL 原样保留，记录旧域名依赖和失效影响 | 引用不可达与 SQL 漏迁分别记录。私有媒体链接不能当作公共图床 |

### 7.4 演练样本

- 至少包含两个栏目下同名分类、停用父级下启用资源、空分类、图片与文字模式、缺图、已填封面后切换模式、单入口和 8 个入口。
- 用含中文、引号、换行、反斜线、`%`、`_` 和 URL 查询参数的合成数据核对 JSONB 数组顺序及字面匹配。选择超过预览数的分类核对“更多”和搜索页分类入口。
- 故意中断演练目标导入，验证整个事务可回滚。确认不会把共享数据库中的其他领域对象当成资源目录备份或回退内容。

## 8 切换与回滚

| 时点 | 现场步骤 | 通过条件 |
| --- | --- | --- |
| 放行前 | 旧库停写，目标隔离。核对全量数据、实际旧链接、典型搜索、停用可见性、RSC 产物和已发布后台路径 | 3 表 33 列可对账，2 个外键无孤儿，入口顺序无差异 |
| 切换 | 通过现有分发切换资源服务，检查公开页面和后台身份，再开放唯一写入端 | 普通访客能查询，后台能受控维护，停用内容不因新站缓存而恢复 |
| 目标未提交 | 回滚事务，复查目标初始状态。需要恢复旧站时先确认没有新写入 | 不产生半套目录。旧写入一旦恢复，再迁必须重取快照 |
| 已提交未开放写入 | 隔离目标，恢复旧服务版本、原分发和导航快照。导航回退使用有效的新修订号 | 旧页面、分类、列表和管理访问仍符合原权限 |
| 已产生新写入 | 冻结双方，对正式基线、旧库和新库做三方比较 | 特别核对新建、物理删除、换分类、启停、入口整体替换与新 slug。不能仅按更新时间追加，不能让已停用或已删内容重新出现 |
| 验收后 | 记录故障数、旧链接、源目标差异、窗口时间和回退点，保留受控备份 | 不擅自清库或继续向旧入口写入 |

## 9 验收清单

新站开发按本项目 TDD 约定，先写失败用例。用真实 PostgreSQL 验证事务、锁和排序，真实 Gateway、Admin、浏览器验证用户入口。根目录 `pnpm test` 之外还要检查发布产物、卸载和升级。

| 编号 | 操作 | 结果 |
| --- | --- | --- |
| C01 | 匿名访问栏目和分类，访问未发布管理路径 | 公开可读，后台不可绕过 |
| C02 | 同名分类分属两个栏目，跨栏目修改分类或资源 | 公开不串数据，非法管理操作拒绝 |
| C03 | 依次关闭栏目、分类、资源，再打开父级 | 展示、总数、搜索和元信息遵守三级可见性 |
| C04 | 预览数取 1、6、12 和越界值，分类数量刚好或超过预览 | 预览与更多入口匹配，非法写入拒绝 |
| C05 | 栏目有 63 个分类时并发新增两个 | 仅允许总数达到 64，停用分类同样计入 |
| C06 | 文字和图片模式来回切换、空图及加载失败 | 保留 URL，占位尺寸稳定，浅色主题独立 |
| C07 | 深浅主题色、空横幅、长标题、多尺寸屏幕 | 文案回退正确，可读且所有操作可达 |
| C08 | 单入口直达、8 入口弹窗、删除并重排、切页 | 首项和顺序无损，切页不残留旧弹窗 |
| C09 | 关键词含通配符、反斜线、中文、超长值或空白 | 字面匹配，栏目和分类数据一致，搜索页不索引 |
| C10 | 分类页搜索、查看完整分类结果、改条数、回退 | 默认进入栏目搜索，按链接保留筛选及页码 |
| C11 | 非法页码、重复值、超过末页、空分类、依赖故障 | 缺失、空集、暂不可用分别呈现 |
| C12 | 管理员完成全部 15 项动作，随后撤权或禁用 | 入口完整，下一次受限请求不能读写 |
| C13 | 只改排序、显式清空角标、替换 links、空更新 | 未提供字段不变，明确清除生效，空更新拒绝 |
| C14 | 删除非空栏目、非空分类、空对象或者已删记录 | 不误级联，冲突和缺失可区分 |
| C15 | 同排序与同时间、并发启停与页面读取 | ID 排序稳定，单页数据和计数同快照 |
| C16 | 最大合法预览量和长 URL 返回、快速换页、关闭页面 | 无截断、无旧请求覆盖，取消可释放 |
| C17 | 同步演练、导入失败、已写入后回退 | 数据与可见性不变，旧写入不覆盖新变更 |

待确认的是单段动态入口与历史链接衔接、管理菜单实际路径和大列表返回方式。上述为迁移设计和未来验收要求，生产版本、账号权限、数据量、服务器窗口及真实回退结果尚待现场核验。
