# @9z/home-shared

提供首页服务 `home` 的内部 Micro 契约，供各发布服务、Admin、用户中心和 Gateway 使用。调用方通过 `@9z/home-shared` 引入客户端。浏览器端可从 `@9z/home-shared/home-layout` 引入纯数据类型和 Zod 校验。

## 首页展示

`homeMemberProfile(account)` 使用已读取的账号生成显示名、邮箱、头像和资料链接。后台预览使用这份展示数据。`homeMemberAccount(account)` 追加当前会话的退出操作地址，供首页和用户中心使用。

`@9z/home-shared/account-menu` 导出客户端组件 `AccountMenu`。首页、博客与个人信息页把它传入 `@9z/ui-shared/site-header` 的 `SitePageHeader`，各页均按 `resolveHome` 提供的站名和链接渲染导航。确认退出后才发送请求。

`resolveHomeAccount(micro, cookie, options?)` 为一次首页请求生成账号区。无 Cookie 时返回访客入口。有 Cookie 时通过 User Center 的 `users.account` 读取当前会话的账号，身份校验仍由 User Center 和 Auth Center 完成。访客使用 Web 登录地址，已登录用户得到昵称、邮箱、个人资料地址及退出操作地址。账号 RPC 失败时返回 `unavailable`，请求取消继续向上传播。该查询独立于 `resolveHome`，账号信息不写入公开布局、导航快照或缓存。

`@9z/home-shared/home-layout` 的 `homeSections` 供正式首页和后台预览按相同规则分组。标题开始新的一节，站点介绍、分栏和服务区块各自独立，原始排列与保存数据不变。

已登录的 `AccountMenu` 可传 `compact` 让 `SiteMemberMenu` 只显示头像，传 `disabled` 禁用触发按钮。菜单和退出确认沿用站点行为。

## 服务发布

服务用 `registerFrontNavigation(micro, snapshot, options?)` 向 `navigation.home.publish` 发布完整快照。当前服务的每次更新递增 `revision`，同版本同内容可以重放。发布 `entries: []` 撤回全部条目。示例中的 `target` 来自发布服务已部署的 RSC 构建。

```ts
import { registerFrontNavigation } from '@9z/home-shared'

await registerFrontNavigation(ctx.micro, {
  namespace: target.moduleId,
  revision,
  entries: [
    { id: 'index', title: '站点导航标题', path: 'index', order: 10 },
    { id: 'featured', title: '可编排区块名称', rsc: target },
  ],
}, { signal })
```

一项可以同时含有 `path` 和 `rsc`。路径相对服务命名空间，导航链接按 `order` 升序显示。RSC 目标包含 `moduleId`、`buildId` 和 `entryId`。发布服务提供对应的 `rsc.render`，负责区块的内容和可见性。多个区块可共用同一构建入口。发布只让区块进入可选目录，管理员在「编排」页选择并保存后才展示。升级构建时沿用稳定的条目 ID。只有目标属于该服务且引用唯一的区块可供编排。

## 读写契约

| 客户端 | Home 内部操作 | 结果 |
| --- | --- | --- |
| `registerFrontNavigation` | `navigation.home.publish` | 写入当前服务快照，成功时客户端返回 `void` |
| `listFrontNavigation` | `navigation.home.list` | 从 PostgreSQL 读取按服务名排序的完整快照，包含已撤回服务的修订号 |
| `optionalFrontNavigation` | `navigation.home.list` | 供只需附带导航的页面使用。RPC 失败时返回空列表，请求取消和响应格式错误继续向上传播 |
| `getHomeLayout` | `navigation.home.layout` | 返回最新布局和只读站点快照 `{ revision, blocks, site }` |
| `saveHomeLayout` | `navigation.home.save` | 写入完整布局，返回新 `revision` 或 `error` |
| `resolveHome` | `navigation.home.resolve` | 返回前台使用的 `HomePageData`，包含 `site`、导航链接与有序正文 |

每个客户端的首参都是 Micro 客户端。两个写操作的第二个参数分别为 `FrontNavigation` 和 `HomeLayout`。读操作不带请求体。所有操作的末参支持 `signal`、`timeoutMs`。客户端不自动重试。写入发出后取消或超时可能已有提交，调用方可重读确认。

`@9z/home-shared/site` 导出 `home.site` 定义、默认值与公开校验契约。首页、编排、博客和资源目录通过 `@9z/home-shared/site-footer` 复用版权、备案、联系方式和附加链接。`SiteFooter` 和 `SiteContact` 可通过 `icons` 传入 `mail`、`external` 图标组件，省略时保留默认图标。返回顶部链接由页面通过 `backToTop` 提供。

布局保存只接受 `revision` 与 `blocks`。标题和段落分别用 `heading` 和 `paragraph`，文案由 `text` 提供。图片使用 `image`、`src` 和 `alt`，链接使用 `link`、`href` 和 `text`。地址允许单斜线开头的站内路径及 HTTP(S) 地址。服务区块只允许 `{ kind: 'rsc', namespace, id }`，同一引用只可出现一次。前台解析结果保留引用并追加当前 `target`。Gateway 调用 `rsc.render` 时仅将已发布的 `{ id }` 作为 `input`，不传账号凭证和编排表单。Home、Gateway 和区块发布方需要配套升级。

正文可以包含 `{ kind: 'columns', columns: [{ width, blocks }, ...] }`，每行 2～4 栏。每个 `width` 是正数百分比，各栏合计 100%，允许浮点舍入误差。栏内的 `blocks` 只允许标题、段落、图片和链接，可以留空。服务区块始终单独占一行。保存和解析首页共用 `homeLocalBlockSchema`，已有单行区块保持原样。

非法请求和过期或冲突的发布快照返回 `INVALID_ARGUMENT`。布局保存冲突返回 `{ error: 'conflict' }`，添加未发布的服务区块返回 `{ error: 'unavailable' }`。列表或首页超过 RPC 响应上限返回 `RESOURCE_EXHAUSTED`。操作仅供内部调用，没有对应的公开 HTTP 写入口。后台保存由 Admin 独立完成鉴权和 HTTP 状态映射。

## 编排与展示

布局用 `{ kind: 'site-intro' }` 引用站点介绍，最多一处且独占一行。布局只记录位置，保留原有手写区块。`introduction(site)` 从当前快照取标语、描述、公开邮箱和社交链接。全部为空时跳过这一行。首个可见标题或首行标语用大标题。联系方式仅在没有可见介绍时移到页脚。

`home.site` 第 2 版仅保留分享标题和摘要。升级已有第 1 版记录时，先备份站点配置并停止旧发布者。在同一事务中锁定 `business_configs` 对应行，移除旧分享图片值，用 `validateValues(site, values)` 校验剩余配置，保存新定义和值，递增修订并通知订阅者。配置服务对未知字段严格校验，新安装可直接注册。历史修改记录保留。

首页与编排通过 `home-content`、`site-intro`、`home-list` 和 `site-footer` 复用组件。首页和博客用 `site-metadata` 输出公开页面元数据。内容详情优先使用自己的标题和摘要。`@9z/home-shared/site-brand` 的 `siteBrand` 插件经 `subscribeConfigs` 订阅 `home.site` 的 `name` 和 `titleSeparator`。页面读取 `ctx.siteBrand.current`。首次快照前使用站点默认值，重新连接时保留上次的值，应用停止时取消订阅。

## 服务区块的发布与渲染

`@9z/home-shared/publisher` 是服务端入口。`reconcileHome` 先读取当前修订，再调用发布方提供的快照生成函数。内容一致时跳过写入。升级或回退期间，只有所有在线实例使用同一构建时才发布该构建的引用。写入超时或修订冲突时回读确认。`maintainNavigation` 在服务启动时执行发布，合并进行中的变更，临时不可用时退避重试，停机时取消并等待任务退出。

每个首页 RSC 区块都要提供预览。`homeControllers(entry, load)` 生成两个内部 Micro 方法。发布方从 `src/controllers/rsc/render.rpc.ts` 和 `src/controllers/navigation/home/preview.rpc.ts` 分别导出 `render` 和 `preview`。二者校验当前构建和入口，使用相同的 `load(ctx, id, signal)` 读取公开内容。发布方返回 `{ title, data }` 或在区块撤回后返回 `null`。正式渲染时依赖暂不可用或调用超时会隐藏对应区块，请求取消向上传播。预览读不到区块时由编排页保留占位。

## 服务区块预览

`getHomePreview(micro, contribution, { signal, timeoutMs })` 调用区块发布服务内部的 `navigation.home.preview`。请求体为 `{ id, target }`，取自 `homeContributions` 返回的条目 ID 与当前 RSC 目标。发布方按 `homePreviewRequest` 校验，拒绝格式错误的请求（`INVALID_ARGUMENT`）和未知区块或构建（`NOT_FOUND`），只从公开数据模型取值。调用方按 `homePreviewSchema` 校验只读内容。

```ts
type Link = { title: string; href: string }
type Card = Link & { id: string; cover?: string; badge?: string; description?: string }
type HomePreview = {
  kind: 'list'
  more: { title: string; href: string }
  empty: string
  items: (Link & { publishedAt: string; summary?: string })[]
} | {
  kind: 'gallery'
  format: 'image' | 'video'
  items: { src: string }[]
} | {
  kind: 'groups'
  more: Link
  items: (Link & { items: Card[] })[]
}
```

发布时间为 ISO 8601 UTC 字符串。链接遵守首页链接规则。摘要为可选的非空纯文本，未填写时省略该字段。`HomeList` 首项摘要最多显示 5 行，其余各显示 1 行，超出部分以省略号收尾。

`@9z/home-shared/home-block` 供发布服务构建区块，编排页复用 `HomeBlockView`。图片按需加载，视频等待播放。画廊和分组没有公开内容时，正式首页省略整块，编辑器仍显示名称与空状态。

区块标题沿用已发布导航。Admin 透传页面取消信号，单次预览限时 1200 毫秒。内容无效或服务暂时不可用时，画布保留区块名称和来源。预览数据不写入布局。公开首页仍由发布服务输出 RSC。

## 验证

从仓库根目录运行 `pnpm --filter @9z/home-shared... build` 和 `pnpm --filter @9z/home-shared test`，集成验证见 [Home 服务](../home-server/README.md)。
