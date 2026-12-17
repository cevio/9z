# MCP OAuth 接入与微服务权限实施方案

目标是让用户在 Codex 中添加本站 MCP 地址，用本站账号登录，在授权中心勾选允许 Codex 执行的操作。已有 Web 登录和站内浏览继续使用 Cookie。超级管理员从用户列表分配业务权限，业务服务负责定义权限并在执行操作时校验。

开发时请按[部署和授权契约](#12-部署和授权契约)配置服务，按[分组和自动挂载规则](#13-编写-mcp-controller)添加 MCP 能力。[本地验收记录](#14-本地验收记录)列出已验证的范围。

| 读者关心的问题 | 章节 |
| --- | --- |
| 一次授权能做什么，谁负责什么 | [行为和边界](#1-行为和边界) · [包与调用方向](#2-包与调用方向) |
| 权限从哪里来，谁可以分配 | [微服务目录](#3-微服务目录) · [用户权限绑定](#4-用户权限绑定) |
| 浏览器、Codex 和 HTTP 客户端如何接入 | [OAuth 流程](#5-oauth-流程) · [授权确认页](#6-授权确认页) · [请求鉴权](#7-请求鉴权) |
| 如何保证换码、刷新、重新授权和撤销正确 | [状态和并发](#8-状态和并发) |
| 如何用 Codex 列表查文章再读正文 | [读取示例](#123-通过-mcp-或-http-读取文章) · [Controller 与 Loader](#13-编写-mcp-controller) |
| 开发和验收 | [实施步骤](#9-实施步骤) · [验收清单](#10-验收清单) · [构建与装配检查](#11-构建与装配检查) |

## 1 行为和边界

### 1.1 贯穿全流程的例子

Blog 提供四项文章管理权限，见 [Blog 目录](../packages/blog-server/src/protocol/scopes.ts)。公开文章仍可匿名阅读，本文中的读取指受保护的文章管理数据。

1. Blog 上线，提供权限及其用途。超级管理员给张三绑定读取、编辑和发布。
2. Codex 发起 OAuth 授权。张三登录并在 `/auth-center/continue` 看到请求方、回调目标和可授权项。没有删除权限，所以列表中没有删除选项。
3. 张三仅勾选读取和编辑。Codex 获得受目标资源和这两项权限约束的访问令牌。Web 会话仍属于张三本人。
4. 超级管理员撤销张三的编辑权限。下一次编辑立即被拒绝，即使既有访问令牌尚未过期。给张三新加删除权限也不会扩大原授权。
5. 张三再次授权同一客户端访问同一资源，只勾选读取。确认成功即替换旧授权，旧访问令牌、刷新令牌及尚未兑换的旧授权码均不能恢复旧范围。如果选择拒绝，已生效的授权保持原状。

### 1.2 权限判定

所有注册用户都可参与授权。授权时和调用时分别计算，同一个 scope 的含义由发布服务维护。以下集合按目标资源分别计算。

| 符号 | 数据来源 | 含义 |
| --- | --- | --- |
| D | 微服务有效目录 | 当前可用且由对应服务声明的权限 |
| U | User Center | 当前账号实际拥有的业务权限，包含已确认的账号策略，禁用账号不能使用 |
| T | 业务服务 | 允许委托给第三方、且适用于当前目标资源的权限 |
| R | 本次经校验的 OAuth 请求 | 客户端指定的业务权限。省略 `scope` 时，R 取当前用户全部可委托权限 D ∩ U ∩ T |
| G | Auth Center | 用户在该客户端、该目标资源下实际同意的权限 |
| P | 业务 Model | 执行当前操作所需的全部权限，可能取决于资源当前状态 |

```text
授权页可选项      = D ∩ U ∩ T ∩ R
用户同意          = 非空的 G，且 G 是提交时可选项的子集
当前账号有效绑定     = D ∩ U
委托调用有效权限  = D ∩ U ∩ T ∩ G ∩ 本次令牌的范围
允许操作          = 凭证有效且适用于此入口和资源，P 全部满足，业务资源检查通过
```

- 以上规则用于声明了权限的受保护操作。匿名阅读、登录注册、找回密码、个人信息编辑等沿用自身契约。不能用“所需权限为空”自动开放一个第三方入口。
- 资源检查包括所属用户、文章状态、管理员限制等。通过 scope 检查不代表可以修改他人的数据。管理员使用第三方客户端也受 G 和令牌目标约束。
- 作用域精确匹配。写入、发布、删除是不同的业务动作。若一次操作需要多个权限，由该操作明确声明。外部输入不能自行声明用户、角色、所需权限或目标服务。
- OAuth 的 scope 表达客户端获准的操作。用户绑定表达账号自身的能力。取消 OAuth 授权不删除账号绑定，修改绑定也不改写历史同意记录。

### 1.3 源码入口

| 入口 | 职责 |
| --- | --- |
| [Gateway 的 MCP 入口](../packages/gateway-server/src/http/mcp.ts) | 按配置装配协议包，进入 MCP 之前拒绝有歧义的凭证头 |
| [Auth Center 装配](../packages/auth-center-server/src/app.ts) 和 [OAuth Model](../packages/auth-center-server/src/models/oauth.model.ts) | 绑定内部 OAuth 回调，处理待授权记录、同意与令牌 |
| [继续页](../packages/auth-center-server/src/controllers/continue.rsc.ts) | Web 会话进入站内继续页，MCP 会话进入[权限选择页](../packages/auth-center-server/src/views/mcp-consent.tsx) |
| [User Center 权限 Model](../packages/user-center-server/src/models/user-scopes.model.ts) | 校验操作人、保存用户绑定、查询当前有效权限 |
| [MCP 共享包](../packages/mcp-shared/src/controllers.ts) | 加载分组内的 Controller 并提供内部 RPC。业务服务通过 Model 执行操作 |

## 2 包与调用方向

| 责任方 | 实现内容 | 公开给谁 |
| --- | --- | --- |
| 各业务微服务 | 定义稳定的业务权限、操作与资源规则，发布本服务权限目录及 MCP 能力，执行 Model | User Center 读取权限，MCP 发现能力，HTTP 与 MCP 适配共用 Model |
| `@9z/user-center-shared` | 权限目录、绑定查询和校验结果的共享类型、编解码、Micro 客户端 | 发布服务、用户中心、授权中心和资源服务 |
| `@9z/user-center-server` | 聚合有效目录，保存账号绑定，维护超级管理员操作和账号可用性，渲染用户权限管理界面 | 后台及需要读取账号权限的内部服务 |
| `@9z/auth-center-shared` | 统一凭证验证契约、已验证调用者类型、客户端和浏览器可用的场景定义 | 受保护的业务入口、登录调用方和应用装配 |
| `@9z/auth-center-server` | 统一登录续接，渲染授权页，保存同意记录，签发、刷新、验证和撤销访问凭证 | Web、MCP 和显式开放的业务 API |
| `@9z/mcp-shared` | 封装官方 SDK、Streamable HTTP、OAuth 协议适配、元数据与挑战、Provider 注册发现、工具、资源和提示词 | 由宿主装配，Auth Center 仅通过该包的公开接口接入 MCP |
| `@9z/gateway-server` | 维持现有文件路由、原始请求头和页面构建归属校验，按 `mcp.origin` 装配协议适配器 | 浏览器和公开客户端 |
| `@9z/admin-server` | 后台外壳、导航、页面准入。用户绑定界面由 User Center 提供 | 各服务的管理页面 |

### 2.1 依赖与信任边界

- MCP 包提供可嵌入的函数或 Cordis 插件。包接收已装配的授权操作和 Provider 发现接口，通过回调取得处理结果。包不导入站点服务实现，不管理站点用户表，不内置 Blog 权限。Auth Center 不直接依赖 SDK，不复制 MCP 参数解析和响应拼装。
- Auth Center 的 Model 管理授权事务。协议适配器负责解析 OAuth 消息、构造 HTTP 响应，使用宿主注入的内部客户端调用这些操作。跨进程传输在共享契约中完成，站点策略放在应用装配层。Gateway 无需识别各业务权限、账号或页面组件。
- 业务 Controller 提取凭证，调用 Auth Center 获取已验证身份，再按需要从 User Center 读取本次涉及的权限。把可信调用上下文传入 `ctx.models`。只查询有关服务和操作，不能为每次业务调用遍历全站服务。User Center 自身的操作在本地 Model 查询用户权限，避免经 Auth Center 循环查询。
- 现有 `authorization.web` 的 `identity({ cookie })` 只为 Web 身份查询服务。内部 `authorization.access` 校验访问令牌、受保护资源和本次操作范围。保留仍在使用的 Web 专用调用，不把 Access Token 伪装成 Cookie。
- 所有目录发布、鉴权、内部授权状态操作只走可信内部协议，普通 RPC 不进入公开 HOM 清单。外部 API 经 `definePublicHOMController()`，页面经 `definePageController()`。业务服务通过公开接口协作，不跨包访问表或 Redis 键。

### 2.2 服务接入需要的操作

下表说明调用方、数据归属和失败处理。实际方法见第 12、13 节。

| 调用方向和动作 | 输入 | 结果及失败处理 |
| --- | --- | --- |
| 业务服务向 User Center 提供目录 | 可核实的服务身份、目录修订、该服务完整条目 | 相同内容重复提交成功，旧修订或同修订异内容拒绝，其他服务不受影响 |
| 超级管理员读取或修改用户绑定 | 可信操作者、目标账号、绑定版本、要增加或移除的权限 | 返回最新绑定和版本。无管理权拒绝，目标不存在报错，并发冲突要求重读 |
| 内部查询账号权限 | 已验证用户 ID、目标服务、候选权限 | 当前账号状态和实际拥有的子集。账号禁用拒绝，依赖不可用与无权限分开 |
| MCP 适配器请求准备授权 | 已规范化的客户端、回调、资源、请求范围、PKCE、state | 返回短效请求引用。无效客户端或回调在本地终止 |
| Auth Center 处理同意或拒绝 | 服务器续接引用、当前会话、一次性表单凭证、决定和选中项 | 同意产生一次性授权码，拒绝返回 OAuth 拒绝结果。过期或重放不能改变授权 |
| 协议层兑换、刷新或撤销 | 客户端、授权类型、绑定凭证及该操作要求的参数 | 令牌响应、撤销结果或标准 OAuth 错误。所有状态变更由 Auth Center 执行 |
| 入口校验调用者 | 凭证、受信入口确定的目标资源和访问场景 | 身份、凭证类型、授权限制或明确失败。不能只返回用户 ID 后丢弃委托边界 |

内部调用透传取消信号。读操作可由调用方重新发起。写操作超时不能推断未提交，按操作的幂等性和可回读结果决定恢复方式。

## 3 微服务目录

### 3.1 一次声明，多处使用

每个业务服务在所属领域定义操作所需权限。目录、后台名称、OAuth 可选范围、HTTP 入口和 MCP 能力引用同一份定义。序列化时只发定义数据，不把处理函数、内部路由或数据库字段暴露给客户端。

下面用一条 Blog 目录示意需要传递的信息。字段是建模示例，权限字符串不成为全站固定枚举。

```json
{
  "namespace": "blog",
  "revision": 7,
  "title": "博客管理",
  "permissions": [
    { "scope": "blog:posts:read", "title": "查看文章", "description": "查看文章及草稿", "delegable": true, "risk": "normal" },
    { "scope": "blog:posts:write", "title": "编辑文章", "description": "创建或修改草稿", "delegable": true, "risk": "normal" },
    { "scope": "blog:posts:publish", "title": "发布文章", "description": "将文章公开", "delegable": true, "risk": "high" },
    { "scope": "blog:posts:delete", "title": "删除文章", "description": "删除允许删除的文章", "delegable": true, "risk": "high" }
  ]
}
```

- 服务拥有自己的命名空间，标识稳定、精确且唯一。名称和说明用于展示。更改标题不改变已有绑定。操作语义扩大时分配新标识，不能用旧授权静默获得新能力。
- 可否分配给账号、可否委托第三方、首次是否勾选分开处理。不可委托的权限可以用于本人操作，但不显示在 OAuth 可选项里。高风险操作可以被明确勾选。
- 资源服务维护“操作 → 所需权限”和“哪些入口接受该操作”。User Center 维护目录与分配，不维护 HTTP 路径或 MCP 工具名。MCP 的 Tool、Resource、Prompt 与 HTTP 操作复用同一业务规则。
- 目录校验在接收边界完成。服务来源不可信、跨命名空间、标识重复或同一修订内容不同，整份拒绝。不能用一份不完整的新目录覆盖其余有效条目。

### 3.2 发布、发现和恢复

现有 Ainess Registry 的 `discovery.list({ service })` 能按**已知服务名**返回注册地址。它不提供权限内容，也不能单靠一次 `pick` 判断所有实例是否已离线。参考 [Blog 导航发布](../packages/blog-server/src/services/navigation.ts) 和 [Ainess Registry 公开接口](../.agents/skills/ainess/references/registry-client.md)。

User Center 通过受信任的 Registry 反向核实。实施步骤如下。

1. 服务在 `microListener` 就绪后通知 User Center 本服务提供目录。服务名是发现线索，不能凭调用者自报的 `namespace` 覆盖别人的数据。可由 User Center 经受信 Registry 反向读取该命名空间的目录，按实际寻址目标确定归属。部署还需保证 Registry 的服务名登记可信。
2. User Center 按服务读取完整快照，校验版本并原子更新有效目录。多实例共用一份当前状态。若采用项目现有 Redis 目录模式，按服务保留修订和停用标记，单键比较修订并写入，权威读取走主节点。用户绑定不从这份缓存反推。
3. 新修订替换旧修订。同修订同内容幂等成功。旧副本的迟到请求不能覆盖新目录。明确撤销某项时用更高修订的完整快照移除它。空快照保留撤回修订，防止旧版本恢复已撤销的权限。
4. 核对服务的登记和目录版本。滚动发布中只使用可证明支持该操作的实例。若路由不能锁定兼容实例，则在混合版本期间只开放所有候选实例共同支持、语义一致且仍在新目录中的权限。不得从多个版本简单取并集。执行端再按本机操作定义校验。
5. 正常退出通过 Ainess 注销当前实例。异常退出依靠 Registry 清理登记，再由目录维护逻辑核对。单副本退出不代表服务撤回整份目录。最后一个可用实例消失，暂停该服务的权限和能力。
6. [Blog 发布任务](../packages/blog-server/src/services/scopes.ts) 在启动时提交目录，成功后每 30 秒重报。服务不可用或超时，从 500 毫秒开始按倍数退避，最长 10 秒。永久错误停止上报并记录，卸载时取消。User Center 查询时通过 Registry 核实在线实例。

| 观察结果 | 管理页与授权页 | 已有绑定和调用 |
| --- | --- | --- |
| 至少一个可用的兼容实例 | 展示有效条目 | 按最新目录与绑定判断 |
| 已确认无实例 | 不能新增授权，后台可标注暂不可用 | 保留绑定，暂停调用。以同一语义恢复上线后，仍有效的绑定可继续使用 |
| Registry 断线或查询超时 | 告知暂时无法核实，禁止以空清单覆盖 | 不删除绑定，不授予无法核实的权限。只影响依赖该结果的操作 |
| 新目录明确删除条目 | 不可新增，已有项标注已撤回 | 停止使用。旧副本重连不能恢复。若未来重新定义不同权限，使用新标识并重新分配 |
| 超级管理员移除绑定 | 本人和第三方后续请求均不再拥有该项 | 权威记录变更后立即重新判定，无需等待令牌过期 |

目录供选择和发现使用。请求执行前只核对相关操作当前是否可用。不能依赖无限期的正向缓存，也不能把读取失败当作有权。一次调用已提交的业务写入不因事后撤权而逆转。

### 3.3 新业务服务的接入清单

以将来新加媒体服务为例，提供方定义权限和说明，关联 Model 输入、资源规则及允许的入口，按需提供 MCP 能力。启动时发布目录，停机时注销实例。用两个副本验证相同目录、升级、撤回和最后实例离线。User Center、Auth Center 和 Gateway 的通用逻辑不增加该服务的名称分支。此例不要求本次实现媒体业务。

## 4 用户权限绑定

### 4.1 超级管理员操作

在现有 [用户列表](../packages/user-center-server/src/views/admin-users-page.tsx) 的 `/control/user-center/users/list` 增加“权限管理”。用户列表和编辑界面均由 User Center 提供。Admin 复用外壳和导航，权限分配的写入及校验归 User Center。

1. 超级管理员打开指定用户的权限面板。服务端从会话确认操作者，重新读取超级管理员状态、目标用户、有效目录、已有绑定和绑定版本。用户 ID 只标识目标账号。
2. 按服务分组，显示名称、说明和选中状态。不可用的历史绑定单独标识，允许超级管理员明确移除。不能因为临时离线、搜索过滤、分组折叠或只加载了部分页面而在保存时隐式清除。
3. 提交明确的增删差异及读取时的版本。Model 在事务中重新校验操作者未禁用且有权限，校验目标、版本和新增项目。重读或锁定账号时沿用[账号管理操作](../packages/user-center-server/src/models/account.model.ts)的固定锁顺序。权限管理操作本身不通过普通业务授权自动开放。
4. 用户绑定按 `(userId, scope)` 唯一保存，绑定表由 User Center 的 TypeORM 实体维护，关联本站用户。账号级绑定版本与差异一起提交，空集合也能检测并发覆盖。目录内容、令牌和客户端名称不复制到绑定表。
5. 成功后回读并展示实际绑定。并发编辑冲突时提示重新读取和核对。失败保留未保存选择。操作者权限被收回、目标不存在、目录变化、服务异常分别处理。未核实写入结果前不显示成功。

初期直接绑定用户与权限。无需角色组、继承、通配符或独立权限平台。身份资料缓存不能充当权限缓存。账号禁用、撤权和移除管理员身份在后续鉴权中读取当前值。

### 4.2 现有后台准入的影响

进入后台要求 `level` 为 1 或 2。用户管理、编排、设置、简历和博客 Web 管理只允许 2。绑定 MCP 权限不会开放后台页面，也不会授权 Cookie 管理请求。

| 检查位置 | 生效规则 |
| --- | --- |
| [Admin 页面入口](../packages/admin-server/src/http/admin-page-access.ts) 与 [作用域转发](../packages/admin-server/src/http/admin-page-scope.ts) | 先检查账号等级 1 或 2，再核对已发布页面和作用域 |
| [User Center 管理 Model](../packages/user-center-server/src/models/user-profile.model.ts) | 账号列表、禁用和分配权限继续验证有管理资格的操作者，不能靠隐藏按钮保护 |
| [Blog 管理页面](../packages/blog-server/src/http/management.ts) 与 [API](../packages/blog-server/src/http/api.ts) | 区分页面访问、列表数据和具体写入。读取编辑表单不能顺带取得发布权限 |
| [Blog Model](../packages/blog-server/src/models/operations.ts) | `manage` 调用 `requireManagement` 校验 Web 超级管理员身份或委托操作要求的权限，具体 Model 继续校验资源状态 |

后台准入和是否允许委托是两个不同决定。即使页面允许进入，写入也必须经过对应 Model 校验。原本不需要管理权限的公开阅读和已登录互动保持原有用户体验。

## 5 OAuth 流程

### 5.1 协议入口

以 Codex 作为 OAuth 公开客户端，本站作为授权服务器和 MCP 资源服务器。用户在浏览器里登录本站。Codex 获得授权码后自行换取访问令牌。本站不会将 Web 会话、用户密码或管理员凭证交给 Codex。

| 阶段 | 客户端与服务端的交互 | 关键验证 |
| --- | --- | --- |
| 连接 | Codex 访问 MCP 资源，未携带有效凭证时返回 401 和 `WWW-Authenticate: Bearer` 挑战 | 给出可信的 `resource_metadata` 地址，在列举任何能力前执行 |
| 资源发现 | 客户端读取受保护资源元数据 | `resource` 与外部实际资源标识一致，`authorization_servers` 指向可信 issuer，元数据仅包含可公开的信息 |
| 授权服务发现 | 从 issuer 发现授权服务器元数据 | 发布真实可用的注册、授权、令牌、撤销地址，支持 `code`、S256 和公开客户端。issuer、元数据和授权响应的 `iss` 一致 |
| 客户端注册 | 支持 DCR，注册 JSON 中包含回调地址和支持的授权类型 | 返回 `client_id`。公开注册不赋予账号权限。验证回调、限制请求体、速率和注册资源占用，不能信任客户端自报名称 |
| 发起授权 | 浏览器携带 `client_id`、`redirect_uri`、`response_type=code`、`resource`、`scope`、`state`、`code_challenge` 和 `code_challenge_method=S256` | 服务端校验注册记录、回调、资源和范围，生成短效待授权记录。保留客户端 state，不将其当作站内防伪凭证 |
| 本站登录 | 通过现有授权入口分派 MCP 场景，复用用户中心登录 | 已登录直接进入确认页，未登录在浏览器中完成验证后恢复原请求 |
| 决定 | 用户在授权中心选择权限并确认或拒绝 | 成功只向已验证回调传一次性 `code`，拒绝返回 `error=access_denied`。两者均按原请求带回 state 和协议要求的 issuer 信息 |
| 换码 | 客户端以表单提交 `grant_type=authorization_code`、code、client_id、redirect_uri、resource、code_verifier | 验证 PKCE 和全部绑定后原子消费一次。返回 `access_token`、`token_type=Bearer`、`expires_in`、实际 `scope`，符合条件时发 `refresh_token` |
| 访问 | 使用 `Authorization: Bearer <access_token>` 发起 MCP 请求或获授权的 HTTP 请求 | 校验实际目标、有效授权、当前账号权限和具体操作，见[请求鉴权](#7-请求鉴权) |
| 续期或撤销 | 按注册和授权结果允许刷新，支持撤销 | 轮换刷新令牌。刷新不能扩大范围。重放和并发处理见[状态和并发](#8-状态和并发) |

实现参照 [MCP 授权规范](https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization)、[资源元数据](https://www.rfc-editor.org/rfc/rfc9728.html)、[授权服务元数据](https://www.rfc-editor.org/rfc/rfc8414.html) 和 [授权响应 issuer](https://www.rfc-editor.org/rfc/rfc9207.html)。按 [Codex MCP 文档](https://developers.openai.com/codex/mcp/) 验证真实客户端。当前 MCP 规范已将 [DCR](https://www.rfc-editor.org/rfc/rfc7591.html) 列为保留兼容的注册方式。本站本期沿用已讨论的 DCR，不声明尚未实现的 CIMD、OIDC 或其他能力。

### 5.2 网站登录如何续接

```text
Codex → MCP 发现和注册 → 浏览器打开授权请求
                              ↓
                  Auth Center 保存校验后的请求
                              ↓
                  /auth-center/start 的 MCP 场景
                         ↙                ↘
               无有效 Web 会话            已登录
                      ↓                      │
             User Center 登录                 │
                      ↓                      │
             Auth Center 完成会话 ───────────┘
                              ↓
                  /auth-center/continue 选择权限
                              ↓
                  Auth Center 核实决定并生成结果
                              ↓
                 OAuth 回调 → Codex 用 PKCE 换码
```

1. 在现有[场景装配](../packages/auth-center-server/src/http/authorization-start.ts)中增加 MCP 处理器。继续用 `/auth-center/start`，通过 `scene=mcp` 分派。除场景外只传不透明的短效请求引用，真实请求及已核准回调保存在服务端。绑定发起浏览器，允许同一浏览器的多个授权标签页独立完成。
2. Web `returnTo` 只接受站内目标。在 [Web 授权存储](../packages/auth-center-server/src/stores/web-store.ts) 中把登录挑战与待授权引用关联。密码登录后，原子消费挑战并恢复关联。外部回调始终保存在授权服务中。
3. 原登录挑战 Cookie 的路径仍为 `/-/user-center`。OAuth 另用每请求独立的 HttpOnly、Secure、SameSite=Lax Cookie 绑定浏览器。继续页同时核实浏览器和当前会话，表单的一次性凭据与这次展示的会话、范围及旧版本绑定。
4. 还要覆盖[登录页已登录分支](../packages/user-center-server/src/controllers/login.rsc.ts)和[登录表单](../packages/user-center-server/src/views/account-page.tsx)的过期重试。目前这两处会根据 Web 的 `returnTo` 拼接继续或重试地址。带挑战的请求应由 Auth Center 识别并恢复原场景，User Center 只消费其返回的站内跳转结果。挑战已失效、账号切换、跨浏览器打开或后退重放时，停止该次流程并提供重新发起的说明。无效的 MCP 请求不能静默转成普通 Web 继续。
5. 确认和拒绝都通过用户主动提交。服务端用已保存的回调和 state 组装结果。外部跳转由 OAuth 协议适配层处理，例如浏览器提交表单后由协议端点重定向。保留 Gateway 对通用页面 Location 的站内限制。不能从客户端接收新的回调去向，也不能让通用页面成为外部跳转器。

### 5.3 登录与令牌的边界

- 对外地址来自可信部署配置。生产使用 HTTPS。校验 Host 和浏览器 Origin，区分无 Origin 的原生客户端、站内授权表单与可跨域读取的发现文档。不能根据任意转发头生成 issuer 或回调。
- 校验注册时的回调集合，授权时按注册值精确匹配。原生客户端使用回环 IP 的动态端口按 [RFC 8252 第 7.3 节](https://www.rfc-editor.org/rfc/rfc8252.html#section-7.3) 处理。只对适用的端口做例外，换码绑定本次授权实际使用的完整回调。无效客户端或回调地址只在本站报错。
- 登录会话、OAuth state、表单防伪凭证、授权码和 [PKCE](https://www.rfc-editor.org/rfc/rfc7636.html) 各自独立。拒绝降级到 plain。缺失、重复、无效的关键参数在接收边界按协议处理。令牌响应和授权页禁止缓存，日志、分析事件、错误页及 Referer 避免泄露凭据。
- 客户端指定 `scope` 时，只展示申请范围内当前用户可委托的权限。省略 `scope` 时，展示当前用户全部可委托权限，默认只勾选普通权限。高风险权限需要用户在本次授权中主动选择。令牌范围以实际同意的权限为上限。不能把 `offline_access` 当作业务权限授给 Model。
- 同一用户、客户端和目标资源的授权使用真实 `client_id` 识别。不同客户端不能凭相同的显示名复用上次选择。DCR 重注册得到新 ID 时按新客户端处理，验收时记录非敏感的客户端标识以区分这两种情况。

## 6 授权确认页

### 6.1 展示与默认值

复用 Auth Center 的 RSC 入口，按场景区分 Web 继续和 MCP 同意。授权页显示当前账号、申请应用、实际回调主机、目标资源和将获得的访问范围。客户端提供的名称和说明按文本展示，不能据此表示应用已经获得本站认证。若 HTTP API 也在本次请求内，页面应明确告知可直接访问的资源。

```text
Codex 请求访问你的账户
当前账号    张三
回调目标    127.0.0.1
目标资源    本站 MCP

[−] 全选                                已选择 2 / 3
  [−] 博客管理                                 2 / 3
      [x] 查看文章      可查看文章及草稿
      [x] 编辑文章      可创建或修改草稿
      [ ] 发布文章      将文章公开，需主动选择

[同意授权并继续]                         [拒绝授权]
```

| 状态 | 勾选和操作 |
| --- | --- |
| 首次授权 | 默认勾选本次可选的普通权限。删除、账号管理等被标记为高风险且可委托的权限默认不选 |
| 同一客户端与资源再次授权 | 只恢复上次有效授权和当前可选项的交集，之前取消的权限和新增权限均不预选。若本次省略 `scope`，即使上次已授权高风险权限，也要重新手动勾选 |
| 再次申请的范围比原来小 | 明示本次同意将替换原授权，旧授权中未包含在本次选择内的项目将被移除 |
| 全选、服务分组、单项 | 同步显示全选、部分选中、未选和数量。全选是用户主动操作，仅覆盖当前可选项。折叠不更改选择 |
| 没有可选项或全部取消 | 显示原因，禁用同意，允许拒绝。空集合不能解释为默认授权 |
| 请求中权限变化 | 重新核对，只保留本次请求中已选且仍可选的权限，包括用户刚刚手动勾选的高风险项。提示变化并要求重新确认 |
| 提交中或提交失败 | 防止重复提交，失败可辨认。结果不明时先确认请求状态，不能自动重放同意动作 |
| 拒绝或关闭页面 | 拒绝消费本次待授权请求，返回拒绝。关闭页面等待短效请求过期，两者都不替换已有授权 |

### 6.2 服务器校验和页面实现

1. 继续页由 Auth Center 从当前会话、待授权记录和 User Center 的当前目录及绑定生成候选项。只把展示所需字段、绑定本次渲染的短效凭证和初始选择传入 Flight。不得把令牌、Verifier、会话 Cookie 或服务端内部授权记录传给组件。
2. 客户端只提交请求引用、确认或拒绝、选择结果以及防伪证明。服务端校验浏览器和会话、同源、一次性凭证与申请记录。拒绝无需非空选择。确认时同时检查“本页原本展示的集合”和“提交时仍然可授权的集合”，防止伪造、陈旧提交和新增权限混入。
3. 选中项写入授权记录和一次性授权码绑定。Token 响应明确返回实际获授 `scope`。刷新只能维持或缩小范围。参见 [OAuth 范围约定](https://www.rfc-editor.org/rfc/rfc6749.html#section-3.3)。
4. [授权页](../packages/auth-center-server/src/views/mcp-consent.tsx)和[用户权限管理](../packages/user-center-server/src/views/admin-user-scopes.tsx)共同使用 [CheckboxGroups](../packages/ui-shared/src/components/checkbox-groups.tsx)，复用 Field、Collapsible 和 Checkbox。两个页面分别提供默认值和保存逻辑。
5. 每组有可见标题，每项有可点击标签和用途说明。折叠按钮与选择框使用独立控件。键盘可逐项操作，半选状态能被辅助技术读取，失败时焦点落到提示处。窄屏长名称可换行。验证默认、焦点、禁用、错误和重复点击。退出登录继续使用原确认弹窗。

## 7 请求鉴权

### 7.1 HTTP 入口的凭证选择

| 入口或凭证组合 | 预期行为 |
| --- | --- |
| 既有 Web 页面、登录及续接 | 保留 Cookie 和原身份流程。MCP 授权确认页也使用登录后的本站会话 |
| 已开放 Bearer 的业务 API，仅有 Cookie | 走 Web 验证，并按当前用户权限和资源规则执行。保留浏览器写操作的来源校验 |
| 已开放 Bearer 的业务 API，出现 Authorization | 只验证该请求头。有效 Cookie 不得补足权限。无效凭证返回 401，身份有效但权限不足返回 403 |
| 有多个或格式含混的 Authorization | 在接收边界拒绝，不能取第一条、拼接解析或退回 Cookie |
| 仅限 Web 的受保护操作 | 不接受 Bearer 代替浏览器流程，也不让未受支持的 Bearer 借 Cookie 完成操作 |
| 缺少凭证 | 公开接口按原匿名规则处理，受保护接口要求认证 |
| MCP 资源入口 | 只接受经本站 OAuth 签发且以该 MCP 为目标的访问令牌。仅 Cookie、静态 Token、Web 会话串或刷新令牌均不能调用 |

Gateway 保留端到端请求头。共享鉴权客户端负责提取最少必要字段，Auth Center 负责认证。业务 Controller 切勿各自实现大小写处理、错误回退或客户端权限转换。令牌必须独立于 Web 会话，浏览器无需读取 HttpOnly Cookie 或另存长期 Access Token。

下面用 TypeScript 表示鉴权后的内部数据形状。委托分支在资源验证后只携带当前资源对应的范围，避免把“未提供范围”和“本人访问”混为一谈。这里不替换现有 `authorization.web` 的编解码契约。

```ts
type VerifiedCaller =
  | {
      kind: 'web'
      userId: string
      authTime: number
      sessionId: string
    }
  | {
      kind: 'delegated'
      userId: string
      authTime: number
      clientId: string
      grantId: string
      resource: string
      scopes: readonly string[]
    }
```

例如用户通过 Codex 编辑文章时，Auth Center 在验证令牌时调用 User Center 的 `users.permissions`，批量查询已授权范围内仍有效的权限。入口把受限身份交给 Blog，Model 再按当前文章状态和操作校验。列表发现按服务批量执行，避免每个工具一次 RPC。

### 7.2 目标资源与操作

**Codex 可以直接调用明确获授权的 HTTP API。** 获得一个 MCP 权限不能推导出可以直接访问任意 HTTP 地址。授权关系以用户、客户端、目标资源为单位保存，校验时再匹配具体操作。

- 客户端申请的目标资源必须与服务端对外发布的规范标识匹配。业务 API 根据入口确定期望资源，不能用请求体中的 `resource` 覆盖。服务端明确记录可访问的资源和对应权限，禁止把多个资源的所有 scope 合并后做任意组合。
- 本期 MCP 和第 12 节列明的文章 API 共用本站 `{origin}/mcp` 受保护资源。Auth Center 每次对比当前配置和授权记录。HTTP 客户端不能在正文中覆盖资源或操作权限。
- MCP Client 能否主动发起普通 HTTP 请求、能否为额外资源申请令牌，要用真实客户端确认。协议验收另用可控 OAuth 测试客户端分别覆盖 MCP 调用和外部 HTTP 直调。禁止将收到的 MCP Token 透传到下游服务。

### 7.3 业务服务怎么接入

[Blog 文章 Model](../packages/blog-server/src/models/post.model.ts) 与 HTTP 和 MCP 入口共用 [postOperationScopes](../packages/blog-server/src/protocol/scopes.ts)。

| 操作 | 当前入口或实现 | 设计与验证重点 |
| --- | --- | --- |
| 读取管理数据 | `blogPosts.list`、`read` 等 | 管理读取与公开文章阅读分开，匿名读者不能读取草稿 |
| 创建草稿 | `POST /-/blog/manage/posts/create` | HTTP 适配器处理上传，MCP 适配器处理工具输入。两者生成相同的 Model 输入，不让工具伪造上传文件引用 |
| 修改文章 | `POST /-/blog/manage/posts/update` | 委托的编辑权限只允许修改草稿。Model 锁定文章后检查状态，防止并发发布后继续修改线上正文 |
| 发布或归档 | `blogPosts.publish`、`archive` | 明确该动作要求的权限，保留当前状态机和发布前审查。仅有读取或编辑不能推导出发布权 |
| 删除 | `blogPosts.delete` | 独立检查删除权限，已发布文章的删除限制继续生效 |

开发时从现有调用链逐项登记方法、目标资源、所需权限、是否允许委托、资源规则、入口状态码和测试。查清 [Blog 页面检查](../packages/blog-server/src/http/management.ts)、API 与 Model 共用的 `requireManagement`、Model 的 `manage` 以及调用同一 Model 的其他入口。只调整明确映射的操作。首页保存、账号禁用、修改资料、退出等不能因支持 Bearer 被自动开放给第三方。

### 7.4 MCP 目录与调用一致性

1. 业务服务提供 MCP 能力及所需权限，保留各自的输入输出 schema 和执行约束。权限目录描述用户可被分配的操作，MCP 能力目录描述客户端可发现的工具、静态资源和提示词。两份目录按业务权限标识关联，不能自动把每个 Model 暴露为工具。
2. MCP 包按当前调用者过滤 `tools/list`、`resources/list` 和 `prompts/list`。能力目录一次返回全部有权访问的条目，`resources/templates/list` 返回空列表。文章游标由 `blog_posts_list` 管理，与能力发现无关。
3. `tools/call`、`resources/read`、`prompts/get` 都重新检查能力存在、最新委托范围和用户权限。只隐藏菜单、目录或工具名不能防止直接调用。静态资源通过已声明的完整 URI 匹配。
4. 通过可信内部调用携带已验证主体、目标和必要权限，Provider 校验消息并调用 Model。不能信任工具参数里的身份。取消向下游传播，超时后终止等待。没有明确幂等保证的写入不自动换实例重放，结果不明先回读。
5. 认证缺失或令牌失效返回 401 和发现挑战。权限不足返回 403，按协议提供 `insufficient_scope`。无效授权请求按协议返回 400。依赖故障不能伪装成用户主动拒绝或空权限，无法核实时受影响的调用失败。传输建立后的业务错误按 SDK 契约映射。
6. 使用[官方传输规范](https://modelcontextprotocol.io/specification/2026-07-28/basic/transports)及实际锁定的 SDK 测试请求。用真实客户端区分旧式初始化与逐请求携带 `_meta` 的消息，记录版本和消息形状。核实所需兼容范围后再启用相应模式，不能只改协议版本字符串。

## 8 状态和并发

### 8.1 状态归属

User Center 的长期绑定由 TypeORM 同步到 PostgreSQL。Auth Center 复用其 Redis，客户端注册和授权都带期限。Redis 应配置持久化及可靠的主节点读写。丢失记录时要求重新注册或授权。

| 记录 | 责任方和存储 | 必须区分的信息与生命周期 |
| --- | --- | --- |
| 有效目录、提供者和修订 | User Center，随服务发现更新 | 命名空间、已核实的修订、完整条目、可用状态、已撤回修订。可重建的目录和长期绑定分开 |
| 账号绑定 | User Center，PostgreSQL | 用户、权限标识、绑定版本。仅超级管理员操作改变，离线时保留 |
| Web 登录挑战和会话 | Auth Center，沿用 Redis | 浏览器绑定、已验证身份、原始认证时间、凭据失效标记。增加与待授权请求的受控关联 |
| 已注册客户端 | Auth Center，Redis | 注册后保留 30 天加 10 分钟。记录客户端 ID、精确回调、授权类型和展示名称。到期后新授权须重新注册 |
| 待授权请求 | Auth Center，Redis | 不透明引用摘要、浏览器绑定、当前账号或登录挑战、客户端、回调、目标、请求范围、PKCE、state、到期时间、显示时的授权版本 |
| 已同意授权 | Auth Center，Redis | 按用户、客户端和资源保留当前版本、范围、凭据失效标记、授权码与令牌摘要，最长 30 天 |
| 授权码 | Auth Center，Redis | 码摘要、授权版本、客户端、实际回调、目标、所选范围和挑战值。短效、单次兑换 |
| 访问与刷新令牌 | Auth Center，Redis | 随机不透明凭证摘要、对应授权及版本、资源、实际范围、到期时间、刷新令牌家族和消费状态。访问与刷新用途分开 |

[Auth Center 装配](../packages/auth-center-server/src/app.ts)无需访问 User Center 数据库。用户权限通过内部请求核实，授权和令牌更新使用 Redis 同槽原子操作。默认客户端注册限制为每分钟全站 60 次。可用性与限流策略需结合实际部署监测。

### 8.2 重新授权的提交点

同一授权的判定键为用户、真实客户端 ID、规范目标资源。**用户确认成功后立即以新选择替换旧选择，不能等下一次刷新或旧令牌过期。** 不同用户、客户端或资源的授权互相隔离。

1. 渲染时读取当前授权版本，生成单次决定凭证。拒绝只消费待授权请求，保留原授权。再次同意即使范围相同，也按本次确认建立新的授权版本。
2. 同意时重新核实身份、有效权限和选中范围，原子占用本次请求。使用比较版本更新或行锁串行化该组合的写入。两个基于同一旧版本打开的窗口不能靠后到请求静默覆盖新选择。版本已变的窗口需要重读再确认。
3. 请求与该客户端、资源下的授权使用相同的 Redis Cluster hash tag。用户标识参与授权键生成。Lua 同时校验原请求和授权版本，写入新的授权和授权码摘要，删除待授权请求。只有脚本提交成功才把授权码放进回调。
4. 换码、令牌验证、刷新均核对权威授权的当前版本和撤销状态。旧版本立即失效，无需扫描所有令牌。即使一个旧刷新请求刚好在替换过程中完成，它生成的凭证仍然绑定旧版本。撤销时也推进版本或保留失效记录，防止删除后重建时旧凭证重新匹配。
5. 提交成功但浏览器断线时不能恢复旧的更大授权。回调结果丢失时重新发起授权。遇到提交结果不明，先按请求标识核实状态，不重复发码或重复消耗旧请求。

[OAuthStore](../packages/auth-center-server/src/stores/oauth-store.ts) 使用单次同槽提交。数据库只维护账号状态与绑定，无跨库事务。兑换、刷新或使用时重新查询用户权限，无法核实时不执行受保护操作。

### 8.3 兑换、刷新和撤销

- 兑换前验证客户端、完整回调、资源、授权版本、账号状态、当前有效范围、过期时间和 S256 校验值。通过后原子消费授权码并建立令牌记录。两个并发兑换最多一次成功。错误的 Verifier 或重放不能生成第二组有效凭证。
- 只有注册和授权策略允许刷新时才签发刷新令牌。轮换时原子标记旧令牌已用并写入新令牌，保留已用标记以识别重放。核对客户端和资源后，先识别已用刷新令牌，再查询用户权限和校验本次请求的范围。旧令牌重放撤销该家族，即使轮换时缩小了权限，也不能把重放当作普通的范围错误。不能撤销另一份新授权。客户端应合并并发刷新，丢失响应后不能无条件重试同一刷新令牌。
- 刷新不重新打开选择页，不自动增加权限。缩小后的访问范围不得超过当前授权和账号有效权限。授权已撤销、已替换、账号不可用或已超出允许期限时停止刷新。参照 [RFC 9700 第 4.14 节](https://www.rfc-editor.org/rfc/rfc9700.html#section-4.14)。
- 主动撤销按 [RFC 7009](https://www.rfc-editor.org/rfc/rfc7009.html) 校验客户端和令牌归属。重复撤销不能泄露令牌是否存在。用户拒绝新申请与撤销已同意的授权是两件事。现有 Web 退出仍按当前会话处理，不用 OAuth Token 替用户退出浏览器。
- 账号禁用或重置密码后，不能通过旧授权、未消费码或刷新令牌恢复访问。Web 和 OAuth 共用账号凭据撤销版本。Redis 的撤销标记保留 30 天加 15 分钟，覆盖最长授权和登录续接时间。标记自然到期时，此前被撤销的凭据已过期，重置后新签发的凭据沿用自己的到期时间。禁用后再启用也不能让旧凭证复活。绑定变更按当前值重新计算，不能仅靠这个版本替代权限检查。
- 随机凭据不明文持久化，日志不记录密码、Cookie、Authorization、授权码、完整回调查询、PKCE Verifier 或刷新令牌。只记录请求关联标识、操作、资源、授权版本、结果类别和必要的故障信息。
- Redis 原子操作优先单键。多键操作围绕同一待授权流程或令牌家族设计相同 hash tag，显式传递所有键，不能对无关用户或随机令牌键做跨槽 Lua。授权版本变更通过权威记录判断，不依赖跨槽全量删除。有效目录和影响授权的读要验证主节点一致性。

### 8.4 失败后的可见结果

| 场景 | 结果 |
| --- | --- |
| 回调未注册、请求关键字段冲突 | 本地拒绝，无外部跳转 |
| 用户拒绝 | 只向已验证的回调返回拒绝，原授权继续有效 |
| 用户权限在确认前被撤销 | 重新展示可用的选项，禁止按旧页面签发 |
| 换码或刷新凭证已失效 | 按协议返回 `invalid_grant`，客户端需要重新授权 |
| 资源或请求范围不可接受 | 分别按协议处理 `invalid_target`、`invalid_scope`，不自动扩权 |
| 权威状态无法读取 | 返回暂不可用，保留已有数据，不降级到其他身份 |
| 用户中心或业务服务离线 | 只拒绝无法安全完成的调用或授权，其他不依赖该能力的入口继续按原行为工作 |

## 9 实施步骤

为服务添加一项可委托能力时，沿实际调用链完成以下工作。

1. **确定资源与操作。** 在所属服务声明权限标识、展示名称、风险级别和能否委托。操作引用同一份权限声明。Model 定义输入、权限判断和资源状态约束。
2. **提供权限目录。** 通过 `scopes.catalog` 提供完整快照，通过 `scopes.publish` 提交目录。User Center 核实在线副本和修订。后台超级管理员给用户绑定所需权限，保存后独立刷新目录。
3. **编写业务 Controller。** 按[第 13 节](#13-编写-mcp-controller)分组并装配 `mcpControllers`。需要开放 HTTP 调用时，额外声明业务 API 并显式指定权限。两个入口共用 Model 和权限定义。
4. **检查登录和授权。** Gateway 和 Auth Center 读取相同的 `mcp.origin`。授权服务通过 `mcpOAuth` 绑定 Model。用隔离账号检查普通 Web 登录、选择权限、拒绝、再次授权、换码、刷新和撤销。
5. **验证调用和退出。** 用仅有读取权限的客户端验证列举、直接调用和写入拒绝。撤销用户绑定、下线服务以及恢复服务后再次检查。对无关服务的故障和请求取消分别验证。执行[验收清单](#10-验收清单)与[构建检查](#11-构建与装配检查)。

## 10 验收清单

### 10.1 环境与命令

先准备隔离测试环境。全仓测试使用已安装的 Chrome、可创建临时 schema 的 PostgreSQL、本机 `redis-server` 和独立 Redis Cluster。严禁把测试连接指向线上。下表沿用已有测试入口，新用例加入责任包的 `test/`。

| 检查 | 条件 |
| --- | --- |
| User Center 与授权中心联调 | `USER_CENTER_PG_TEST_URL`，集群测试用 `USER_CENTER_TEST_REDIS_NODES`，值为启动节点 JSON 数组 |
| Admin、Home 与 Gateway | `HOME_PG_TEST_URL`，Home 集群测试用 `HOME_TEST_REDIS_NODES`，值为启动节点 JSON 数组 |
| Blog 端到端 | `BLOG_PG_TEST_URL`，集群测试用 `BLOG_TEST_REDIS_NODES`，值为启动节点 JSON 数组 |
| Auth Center 当前存储 | 单机测试自行拉起 Redis。`AUTH_CENTER_TEST_REDIS_NODES` 使用本机端口逗号列表，与其他包的 JSON 格式不同 |
| 新增客户端、授权持久化与 MCP 服务 | 使用隔离数据库和测试客户端，启动真实 Registry、Config Center、HTTP 宿主、Auth Center、User Center 和至少一个业务 Provider，测试两个授权实例共享状态 |

在工作区根目录执行。第一次不设置集群变量跑单机，第二次按责任包设置集群变量复跑相关测试。检查输出中的跳过项，缺少条件的测试单列未验证。

```sh
pnpm test

# 已完成构建后，可针对问题单独复跑
pnpm --filter @9z/auth-center-server test
pnpm --filter @9z/user-center-server test
pnpm --filter @9z/admin-server test
pnpm --filter @9z/gateway-server test
pnpm --filter @9z/blog-server test
```

`pnpm test` 包括 lint、工作区构建、类型检查和各包测试。单独执行 `pnpm typecheck` 前先 `pnpm build`。新增共享包也要在根命令中实际运行。构建后用 `pnpm pack` 和安装后的公开入口验证运行产物，启用生命周期脚本。

### 10.2 从 Codex 验证

用隔离的 Codex 测试配置和普通测试账号。`MCP_URL` 取实际对外 URL。先核对 `codex --version`、`codex mcp add --help` 和 `codex mcp login --help`。下面的参数已在本机 `codex-cli 0.154.0` 帮助中核对，scope 示例要替换为测试服务实际发布的值。

```sh
codex mcp add site-test --url "$MCP_URL"
codex mcp list
codex mcp login site-test --oauth-client-registration dcr --scopes blog:posts:read,blog:posts:write
```

1. 添加服务器时若已自动进入登录，先完成该次流程。显式 `login` 用于需要单独发起或复测指定范围的场景。不要配置静态 Bearer 环境变量。
2. 验证发现文档、动态注册、回环地址、首次登录、已有会话和继续页。确认实际申请范围与授权页对上。分别勾选读取、读取加写入，用两次能力调用比较返回结果和业务数据。
3. 用同一个客户端 ID 再次缩小授权范围。若 CLI 重新注册，改用固定测试客户端重现“同一授权被替换”。使用受控测试夹具保留前次凭据并验证失效，不能从真实用户的客户端存储提取凭据。
4. 通过官方 SDK 测试客户端补验 Codex 界面未呈现的 Resources、Prompts、目录分页、取消、刷新重放和不同资源的 HTTP 直调。一次真实客户端登录成功不能代替这些验证。

### 10.3 按情形验收

| 编号 | 操作 | 应观察到的结果 |
| --- | --- | --- |
| T01 | 新服务首次提供目录，多个副本重复登记 | 同一服务同一目录只显示一次，其他服务目录不变 |
| T02 | 旧修订迟到、同修订异内容、跨服务伪造、空快照撤回 | 拒绝覆盖或按撤回生效，旧副本不能恢复撤销条目 |
| T03 | 两副本下线一个、全部下线、重新上线 | 依次为仍可用、暂停、恢复，账号绑定不因离线被删 |
| T04 | Registry 断线、目录丢失、User Center 重启 | 与明确空目录区分，不能越权或清空绑定，恢复后可重建 |
| T05 | 超级管理员增删权限后回读，两个超级管理员同时保存 | 持久化正确，旧版本提交不能覆盖新结果 |
| T06 | 普通用户直接请求绑定接口，或保存前超级管理员失权 | 拒绝并保证数据不变，不能借自己拥有的委托权限给自己加权 |
| T07 | 仅 Cookie、有效 Bearer、无效 Bearer 加有效 Cookie、重复 Authorization | 前两类按允许范围验证，后两类拒绝。不能由 Cookie 补足委托权限 |
| T08 | 重跑注册必填昵称、登录、个人信息编辑、重置密码、退出、已登录浏览和 RSC 导航 | 站内 Web 行为保持，退出仍需确认，外部 returnTo 继续被拒绝 |
| T09 | 未认证、静态 Token、Web 会话串访问 MCP | 401，发现挑战正确，不返回能力目录 |
| T10 | Codex 自动发现、DCR、PKCE，浏览器未登录或已有会话 | 两条路径均只进入一次授权选择。登录后仍回到同一申请 |
| T11 | 未注册回调、错误资源、错误 PKCE、回调参数替换、跨站提交 | 无错误目标跳转，无凭证泄露，无越权授权 |
| T12 | 首次打开、全选、半选、逐项取消、全部取消 | 省略 `scope` 时列出全部可委托权限，指定时仅列出申请范围内的可委托权限。普通项默认勾选，高风险默认未选，计数正确，空选不可同意 |
| T13 | 重新授权时出现新权限、上次取消项和已失权限 | 只恢复上次有效且本次可选的选择，新增项默认未选。省略 `scope` 时高风险项始终不预选 |
| T14 | 篡改选中项、切换账号、两个标签页并发确认 | 不能扩大范围、串用身份或用旧页面覆盖新授权 |
| T15 | 拒绝、关闭页面、重复提交、过期后重放 | 拒绝和关闭不改变原授权，重复提交不产生第二次有效决定 |
| T16 | 只同意读取，尝试写入、直接指定不可见工具、读取越权 URI | 目录与执行一致拒绝，业务表和外部资源无副作用 |
| T17 | 两次并发换码，使用错误 client_id、redirect_uri 或资源换码 | 有效请求最多成功一次，绑定不符时不发令牌 |
| T18 | 同客户端同资源缩小范围，旧码、旧访问令牌和刷新令牌分别重试 | 确认提交后全部失效，其他用户、客户端和资源不受影响 |
| T19 | 刷新成功、重放旧刷新凭证、撤销后再次刷新 | 不扩权，按家族撤销，旧家族不能影响新授权 |
| T20 | 超级管理员撤掉编辑权限、新增删除权限、禁用后再恢复账号 | 后续编辑被拒绝，旧授权不会新增删除权，旧凭证不能随恢复重新生效 |
| T21 | MCP 专用凭证直调独立 API，与已获准目标的 API 凭证对照 | 目标不符拒绝，目标和权限都匹配才可执行。本人账号权限仍是上限 |
| T22 | 两个用户分别列出 Tools、Resources 和 Prompts，查询模板并按权限调用 | 仅显示自己的能力，模板列表为空，按真实 SDK 验证协议握手 |
| T23 | 仅草稿编辑权限操作已发布文章，绕过 UI 直接调用 HTTP 或 MCP | 两个入口执行同一资源规则，线上文章没有变化 |
| T24 | 在写码、授权提交、回调、刷新各阶段注入故障 | 无孤立有效凭证、旧范围复活或重复提交。数据库与 Redis 恢复后状态可核实 |
| T25 | 两个 Auth Center 实例交叉授权、兑换、刷新、撤销，切换单节点与真实集群 | 状态一致，无跨槽失败。重启不丢长期绑定，过期时间没有意外延长 |
| T26 | 导航离开、客户端取消、Provider 停止、宿主优雅停机 | 请求终止或排空，无重复写入，无遗留注册、连接和重试任务 |
| T27 | 桌面与窄屏、键盘操作、禁用和错误提示、浏览器控制台 | 两个权限界面可操作，焦点可见，无横向溢出、凭据泄露和水合错误 |
| T28 | 分别使用普通成员、管理员和超级管理员（分别覆盖有无业务权限绑定）直接访问后台 URL 与 API | 页面、菜单、接口和 Model 符合确认的准入矩阵，系统管理权限仍被隔离 |

每项记录环境、构建标识、客户端版本、前置授权、操作、响应状态及写后回读结果。保存脱敏证据。测试中对数据库、Redis 和浏览器凭据使用隔离实例或数据域，结束后清理本次创建的资源。

## 11 构建与装配检查

从工作区根目录运行 `pnpm test`，按依赖顺序完成构建、类型检查和测试。使用 `pnpm --dir packages/blog-server pack` 检查真实安装包。

- Blog 的工具位于 `dist/controllers/(mcp)/posts/*.mcp.js`。包内包含本服务的发布清单与对应构建，Gateway 只打包本地首页。
- 通过服务命令连接同一 Registry。空缓存 Gateway 能按需获取授权页和登录页的构建。业务服务负责鉴权与 Flight 渲染。
- 检查 Registry 登记与 `hom.list`。业务能力随实例登记和撤销，MCP 的内部 RPC 不出现在公开清单。命名冲突在监听前报错。
- 用授权范围不同的两个客户端核对工具列表和直接调用。缺少权限时拒绝调用。停止最后一个提供者后，已绑定权限暂停生效。

## 12 部署和授权契约

### 12.1 部署和发现

在配置中心的 `gateway.config.yaml` 中加入下列配置。替换示例域名，不要带末尾斜杠、路径或查询参数。

```yaml
mcp:
  origin: https://example.org
```

Gateway 与 Auth Center 共同读取 [mcpSettings](../packages/mcp-shared/src/config.ts) 的启动值。更换公网地址时同步重启两者。缺省不挂载 MCP。公网使用 HTTPS，开发允许本机回环 HTTP。代理保留 Host、Origin、Authorization、Cookie、响应挑战和重定向，允许流式响应。只对以下路径启用协议适配，原页面与 HOM 路由规则不变。

| 方法和地址 | 处理过程 |
| --- | --- |
| `GET /.well-known/oauth-protected-resource/mcp` 或根级 `/.well-known/oauth-protected-resource` | 声明资源 `{origin}/mcp` 和授权服务 |
| `GET /.well-known/oauth-authorization-server` | 返回 issuer、端点、公开客户端和 S256 元数据 |
| `POST /mcp/oauth/register` | JSON 动态注册。回调限 HTTPS 或本机回环 HTTP。公开客户端使用 `none`，需要刷新时在 `grant_types` 声明 `refresh_token` |
| `GET /mcp/oauth/authorize` | 校验已登记回调、`resource`、`code_challenge_method=S256` 等参数。省略 `scope` 时展示当前用户全部可委托权限，只预选普通权限 |
| `GET /auth-center/start?scene=mcp&request=…` | 无会话先到 User Center 登录。已有会话直接跳回 `/auth-center/continue?scene=mcp&request=…` |
| `POST /mcp/oauth/authorize` | 同源表单提交 `request`、`proof`、`decision` 和勾选的多个 `scope`。同意或拒绝后由协议层 303 回调，带回 `iss`、原 `state` 及 `code` 或 `error` |
| `POST /mcp/oauth/token`、`POST /mcp/oauth/revoke` | 表单换码、轮换刷新令牌或撤销该授权。验证客户端、凭证用途与归属 |
| `/mcp` | 官方 SDK 2 的 Streamable HTTP。支持现代请求和无状态的旧版握手。访问之前必须提供 OAuth Access Token |

待授权请求有效 10 分钟，授权码有效 1 分钟。访问令牌最长 1 小时，刷新家族从同意起最长 30 天，轮换不延期。同一授权当前只保留一对有效令牌，重新同意立即替换旧版本。拒绝保留旧授权。普通 Web 登录只显示“已登录”和继续按钮，不展示权限，也不会向网页下发 OAuth 令牌。

### 12.2 分配与执行

超级管理员在 `/control/user-center/users/list` 打开权限管理。权限绑定独立于账号等级。管理身份不会自动授予第三方调用能力，降级也不会更改原有 MCP 绑定。普通成员可以委托已获授权的操作。

- `GET /-/user-center/users/scopes?userId=…` 返回 `{ version, scopes, catalogs }`。已有绑定中不在有效目录的项单独显示。
- `PATCH /-/user-center/users/scopes` 提交 `{ userId, version, add, remove }`，每项都是完整的 scope 标识。由 Cookie 确定操作者并核实超级管理员身份。先检查管理权限与版本，在事务外核实新增项的目录，随后在短事务内按 ID 顺序锁定两方账号，复核管理权限、版本和变更集。只撤销时无需访问目录。冲突返回 409，空绑定也保留版本。PATCH 成功仅返回已提交的 `{ version, scopes }`。页面先应用保存结果，再单独 GET 刷新目录。刷新失败时保留保存结果并提示重新读取，避免重复提交。
- `scopes.publish` 接收服务提交。User Center 用 Registry 列出的真实地址查每个实例的 `scopes.catalog`，按 namespace 核实。Blog 在 Micro 启动后提交，每 30 秒重报，临时不可达时从 500 毫秒指数退避到 10 秒，卸载中止。查询按候选服务实时核对，反查预算为 3 秒。确认最后一个实例离线后暂停使用，保留绑定、授权和最近修订。服务重新上线且目录兼容时恢复。
- `users.permissions` 以 `{ userId, candidates? }` 查询账号当前有效目录。账号不允许访问时返回 `null`，无权限返回空数组，依赖不可用不授予权限。`users.consent` 使用同一查询参数，返回 `{ email, groups }` 或 `null`。授权页用登录流程已验证的账号 ID 一次查询，User Center 不再回调 Auth Center 验证同一会话。
- [Auth Center 装配](../packages/auth-center-server/src/app.ts) 使用 `mcpOAuth` 提供内部 `mcp.oauth`，在 `publicHOMControllers` 的 `inject` 中声明 `mcpOAuth`。插件将解析后的命令和取消信号交给 `models.oauth.protocol`，无需在 `controllers/` 编写此 RPC 文件。模型处理注册、授权准备及决定、换码、刷新和撤销。凭证验证独立使用 [`@9z/auth-center-shared/access`](../packages/auth-center-shared/src/access.ts) 的 `authorization.access`。它接收 `{ token, resource?, scope? }`，返回已验证的身份和当前有效范围，凭证失效返回 `null`。MCP 始终传入配置的 `resource`。`scope: null` 只验身份，省略 `scope` 用于列举，传入单项 `scope` 用于调用。直接 HTTP 调用由服务端提供操作所需的权限，Auth Center 校验本站资源。上述方法均为内部 Micro 接口。
- 多个服务的目录合并后可能超过单帧。`users.permissions`、`users.consent` 和公开的 `users.scopes` 通过 `RpcMode.ServerStream` 分帧返回，由 `getUserScopes`、`getConsentAccount` 和 Gateway 分别还原。单次目录发布、单个实例的目录响应和绑定请求仍受 Ainess 单帧限制。部署时同步更新 User Center 和 `getUserScopes` 的调用方。
- 开放委托的 HTTP 入口调用 `delegatedIdentity(client, values, scope, signal)`。操作所需的 `scope` 由 Controller 提供，Auth Center 取它与该令牌授权范围的交集再查询账号和目录。未获委托时仍检查账号状态，有效身份返回空权限。

| Blog 文章权限 | MCP 工具后缀 | 风险及边界 |
| --- | --- | --- |
| `blog:posts:read` | `list`、`read` | 普通，读取文章及草稿 |
| `blog:posts:write` | `create`、`update`、`audit` | 普通，新建草稿、修改草稿和内容检查 |
| `blog:posts:publish` | `publish`、`archive` | 高风险，执行发布和归档，发布仍须通过文章检查 |
| `blog:posts:delete` | `delete` | 高风险，已发布文章不能直接删除 |

工具名以 `blog_posts_` 开头。对应 HTTP 操作公开于 `POST /-/blog/manage/posts/{操作}`，`create`、`update` 和 `audit` 保留现有 Markdown 上传约定。高风险项须在请求范围内且由用户主动选择。首页编排、账号管理、退出登录等仅限浏览器的操作拒绝携带 Authorization 的请求。

### 12.3 通过 MCP 或 HTTP 读取文章

在授权页勾选“查看文章”即可授予 `blog:posts:read`。Codex 对 `/mcp` 使用 `tools/list` 发现工具。只授予这一项时，只能看到下表的两个工具。业务查询使用 `tools/call`，两个工具直接调用 Blog Model。

| MCP 工具 | HTTP 入口（POST JSON） | Model 与返回值 |
| --- | --- | --- |
| [`blog_posts_list`](../packages/blog-server/src/controllers/(mcp)/posts/list.mcp.ts) | [`/-/blog/manage/posts/list`](../packages/blog-server/src/controllers/manage/posts/list.rpc.ts) | `blogPosts.list` 返回 `{ items, nextCursor }`，按创建时间倒序，摘要包含 ID、状态、分类 ID、标签等，省略正文 |
| [`blog_posts_read`](../packages/blog-server/src/controllers/(mcp)/posts/read.mcp.ts) | [`/-/blog/manage/posts/read`](../packages/blog-server/src/controllers/manage/posts/read.rpc.ts) | `blogPosts.read` 返回单篇详情，含完整 Markdown `content`、`version`、`viewCount` |

1. 首次查询可传 `{}`。按需传 `limit`（1 至 100，默认 50）、`status`（`draft`、`published` 或 `archived`）、`categoryId`（UUID）。下一页传回 `cursor: nextCursor` 并保留筛选条件，`nextCursor` 为 `null` 时结束。
2. 取 `items` 中一项的 `id`（UUID）调用详情。MCP 的 `params.arguments` 与 HTTP 的 JSON 请求体相同。工具结果的 `content[0].text` 解析为 JSON 后，和 HTTP 响应体使用同一份[字段定义](../packages/blog-server/src/protocol/posts.ts)。
3. 两个入口均接受同一资源的 OAuth 访问令牌，由 Blog Model 校验 `blog:posts:read`。撤权后重新列工具将看不到这两项，按名直调会得到 `isError: true`，有效令牌调用对应 HTTP API 得到 403。无效令牌得到 401，即便同时携带超级管理员 Cookie 也不会切换身份。
4. 列表和长文可超过单个 RPC 帧。MCP 使用双向流。两个 HTTP 入口使用 `RpcMode.ServerStream`，由 `@9z/gateway-shared` 分帧传输并还原一份 HOM 响应。调用方无需分段拼接或额外下载。

以下为 MCP 调用示例，第二次调用的 ID 取自第一次返回的列表。

```json
{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"blog_posts_list","arguments":{"status":"draft","limit":10}}}
```

```json
{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"blog_posts_read","arguments":{"id":"1a6b4595-f9f2-4d57-b13d-3c73c8f0bfcf"}}}
```

## 13 编写 MCP Controller

### 13.1 按资源分组

各服务统一在 `src/controllers/(mcp)/<资源>/<操作>.mcp.ts` 中编写工具、资源和提示词。每个文件默认导出一个 `defineMCP`。以 Blog 的文章管理为例，目录中的相关入口如下。

```text
src/controllers/
├── (mcp)/
│   └── posts/
│       ├── list.mcp.ts
│       ├── read.mcp.ts
│       └── create.mcp.ts
└── manage/
    ├── posts.rsc.ts
    └── posts/
        ├── list.rpc.ts
        └── read.rpc.ts
```

`(mcp)` 是源码分组，Loader 仍递归匹配 `src/controllers/**/*.mcp.ts`。工具和提示词按 `name` 查找，资源按 `uri` 查找。移动文件不会改变工具名、权限标识或 HTTP 地址。例如 `blog_posts_read` 与 `POST /-/blog/manage/posts/read` 分别由各自的 Controller 进入同一个 Blog Model。下面是 [Blog 文章详情](../packages/blog-server/src/controllers/(mcp)/posts/read.mcp.ts) 的实现。

```ts
import { defineMCP } from '@9z/mcp-shared'
import { byId } from '../../../protocol/inputs.js'
import { postReadResult } from '../../../protocol/posts.js'
import { postOperationScopes } from '../../../protocol/scopes.js'
import type {} from '../../../models/post.model.js'

export default defineMCP({
  kind: 'tool',
  name: 'blog_posts_read',
  description: '按文章 id 读取详情和完整 Markdown 正文，包括有权访问的草稿',
  scope: postOperationScopes.read,
  input: byId,
  async handle(input, { ctx, caller, signal }) {
    return postReadResult(await ctx.models.blogPosts.read(input, { caller, signal }))
  },
})
```

1. 在服务内声明权限目录、风险等级和可委托性。`scope` 必须属于提供服务，Model 用同一标识校验。仅增加 Controller 不会给用户增加权限。
2. `kind` 可选 `tool`、`resource`、`prompt`。工具使用 Zod 对象生成输入 JSON Schema。静态资源需要唯一的绝对 `uri` 和空对象输入。提示词参数来自 MCP 的字符串参数。`handle` 接收校验后的输入、Cordis 上下文、受限调用者和取消信号，返回可序列化结果。协议包把结果转换为工具文本、资源文本或提示消息。

### 13.2 自动挂载内部 RPC

| 服务职责 | 在应用中装配 | 自动提供的内部方法 |
| --- | --- | --- |
| 提供工具、资源或提示词 | `mcpControllers` | `mcp.route` 核实单条路由，`mcp.provider` 列举或执行能力 |
| Auth Center 处理 OAuth | `mcpOAuth` | `mcp.oauth` 解析请求并将命令和取消信号交给授权 Model |
| Gateway 提供公网入口 | `createMicroEndpoint` | Gateway 使用现有 HTTP 入口调用上述内部方法 |

提供能力的服务只在应用入口装配一次。以下摘自 [Blog 的装配方式](../packages/blog-server/src/app.ts)。`operations` 是应用使用的 Model 依赖名。页面、RPC 和 MCP 复用同一个编译目录。

```ts
const controllerDirectory = new URL('./controllers/', import.meta.url)
const plugins = [
  use(microWithRegistry()),
  use(mcpControllers(blog, controllerDirectory, ['models', ...operations])),
  use(publicHOMControllers({
    directory: controllerDirectory,
    scopePage: scopedPage,
    renderPageError: pageError,
    inject: ['micro', 'mcpControllers', 'blogView', 'models', ...operations],
  })),
]
```

[Auth Center](../packages/auth-center-server/src/app.ts) 保留自己的 Micro 服务名，在 `plugins` 中加入以下插件，并把 `mcpOAuth` 加入本服务 `publicHOMControllers` 的 `inject`。单独提供 OAuth 时无需加载业务工具。

```ts
use(mcpOAuth(
  ctx => (command, signal) => ctx.models.oauth.protocol(command, { signal, caller: null }),
  ['models', 'models.oauth', 'models.oauth.protocol'],
))
```

1. [Loader](../packages/mcp-shared/src/controllers.ts) 调用 `@ainess/loader` 扫描构建后的 `*.mcp.js` 和 `*.mcp.mjs`，整批导入成功才在上下文提供能力。默认导出无效、名称重复、资源 URI 冲突或跨命名空间声明会阻止启动。服务停止时释放上下文并取消加载。
2. 插件通过 [provideInternalMethods](../packages/gateway-shared/src/public-hom.ts) 将内部方法绑定到提供的服务实例。`publicHOMControllers` 等待声明的依赖就绪，在监听前只合并这些服务和文件声明的方法。以上三个内部方法都不进入 `hom.list`，不能通过 `/-/{服务}/mcp/...` 访问。重复方法名或占用保留名称会阻止启动。Cordis 在插件卸载时清理注册。
3. `mcpControllers` 同时提供 `microServices`。[内部路由](../packages/mcp-shared/src/routing.ts) 对工具和提示使用名称，对资源使用 URI，生成 `mcp:<kind>:<SHA-256 的 base64url 摘要>`。Ainess `microListener` 在同一 Micro 地址注册服务及各条路由，停止时一并撤销。此标识仅供 Registry 使用，外部名称和 URL 保持不变。
业务服务只编写分组内的 `*.mcp.ts`。首次完成装配后，新增操作时按需更新权限目录和 Model。`mcp.route`、`mcp.provider`、`mcp.oauth` 由共享包提供，不在业务目录重复声明。

### 13.3 验证列举和调用

1. 列举时按当前有效权限分组。每个候选服务只收到自己的 scope，`mcp.provider` 只列出当前允许的条目。仅支持 HTTP 的服务可没有此方法。列举时忽略其 `NOT_FOUND`，其余传输失败上报。
2. 调用可以直接发给任一 Gateway，无需先列举。Gateway 验证身份后查单条路由，使用 `mcp.route` 向登记的副本提交路由标识，读取 `{ name, scope }`。查询不含访问令牌或用户信息。没有登记、核实超时、不同服务重名或副本返回不同权限时均不执行。Auth Center 只对目标 scope 核实委托、账号绑定和在线目录。Gateway 沿同一条 Registry 路由调用 `mcp.provider`，只向登记此操作的实例传递仅含该项权限的调用者。服务复核类型、名称、资源 URI、权限及参数后调用 Model。使用双向流按 `rpcPayloadLimit()` 分块传输长文章。取消信号传至 Model，失败不自动重放写入。

复现与验收见第 10 节。包内测试分别覆盖协议、加载与冲突、用户绑定和令牌原子性。整站测试入口为 [Blog website](../packages/blog-server/test/website.test.ts) 和 [OAuth 联调](../packages/blog-server/test/support/oauth.ts)。

## 14 本地验收记录

### 2026-12-15 分组与自动挂载

- 在隔离 PostgreSQL 和本机 Redis 上执行 `pnpm test`，252 项通过。另用三主三从 Redis Cluster 复测 Auth Center、User Center 和 Blog，109 项通过。两轮均无跳过。
- 检查 16 个包的实际归档，在工作区之外安装并运行六个服务命令。通过 Chrome 和模拟客户端完成 OAuth、权限选择、授权替换、MCP 调用及 HTTP 对照。Blog 归档包含 `dist/controllers/(mcp)/posts/` 下的 8 个工具。三个 MCP 内部方法均未暴露在 HTTP API 下。四个页面服务也通过同一装配机制提供[内部 RSC 接口](../packages/rsc-shared/README.md#构建与装配)，逐个验证了构建标识、拉取、缓存命中及 HTTP 隔离。
- 两个客户端连接同一 Registry，两个 Blog 实例提供工具，另一个实例只登记服务名。客户端未先列举即可调用文章列表，未登记工具的实例收到 0 次调用。提供工具的实例依次停机后，8 条登记各自从两个副本降到一个，再降到零。

### 2026-12-14 OAuth 流程

2026-12-14 在隔离 PostgreSQL 和三节点 Redis Cluster 上运行 `pnpm test`，包含 Biome、各包构建、类型检查和测试，214 项通过，0 项跳过。单节点 Redis 上单独运行 Auth Center 测试，22 项通过。

- 通过真实 Registry、Gateway、Auth Center、User Center、Blog 和 Chrome 验证账号登录、超级管理员分配、同意页选择、范围变化后重选、拒绝、重新授权、换码、刷新、撤销和服务上下线。撤销用户权限会立即影响下一次列举、按名调用和直接 HTTP 请求。
- 用同一枚只读令牌调用 `blog_posts_list` 和 `blog_posts_read`，再与两个 HTTP POST 的响应逐项比较。覆盖筛选、游标、参数错误、无权访问，以及超过 64 KiB 的中文 Markdown。独立验证 Cookie 超级管理员、无凭据和同时提交无效 Bearer 与有效 Cookie 的情况。
- 在隔离的 `CODEX_HOME` 使用 Codex CLI 0.154.0，申请 `blog:posts:read`，经 DCR、S256 PKCE 和浏览器授权完成回环登录。工具调用由整站联调测试执行。官方 SDK 2.0.0 客户端另测 `legacy` 和 `auto` 两种协商模式、工具、静态资源和提示词。
- 实际打包并核对 10 个受影响包的公开入口与依赖、服务发布清单和构建资源。解包后加载五个服务入口及 Blog 的 8 个 MCP Controller，只有读取权限时恰好列出两个读取工具。
- 以上验证使用本地环境，未对公网域名、生产反向代理或生产数据库做变更。
