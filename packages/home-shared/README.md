# @9z/home-shared

提供首页服务 `home` 的内部 Micro 契约，供各发布服务、Admin、用户中心和 Gateway 使用。调用方通过 `@9z/home-shared` 引入客户端。浏览器端可从 `@9z/home-shared/home-layout` 引入纯数据类型和 Zod 校验。

## 首页展示

`homeMemberProfile(account)` 使用已读取的账号生成显示名、邮箱、头像和资料链接。后台预览使用这份展示数据。`homeMemberAccount(account)` 追加当前会话的退出操作地址，供首页和用户中心使用。

`@9z/home-shared/account-menu` 导出客户端组件 `AccountMenu`。首页与个人信息页把它传入 `@9z/ui-shared/site-header` 的 `SitePageHeader`，两页均按 `resolveHome` 提供的站名和链接渲染导航。确认退出后才发送请求。

`resolveHomeAccount(micro, cookie, options?)` 为一次首页请求生成账号区。无 Cookie 时返回访客入口。有 Cookie 时通过 User Center 的 `users.account` 读取当前会话的账号，身份校验仍由 User Center 和 Auth Center 完成。访客使用 Web 登录地址，已登录用户得到昵称、邮箱、个人资料地址及退出操作地址。账号 RPC 失败时返回 `unavailable`，请求取消继续向上传播。该查询独立于 `resolveHome`，账号信息不写入公开布局、导航快照或缓存。

`@9z/home-shared/home-layout` 的 `homeSections` 供正式首页和后台预览按相同规则分组。标题开始新的一节，分栏和服务区块各自独立，原始排列与保存数据不变。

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

一项可以同时含有 `path` 和 `rsc`。路径相对服务命名空间，导航链接按 `order` 升序显示。RSC 目标包含 `moduleId`、`buildId` 和 `entryId`。发布服务提供对应的 `rsc.render`，负责区块的内容和可见性。发布只让区块进入可选目录，管理员在「编排」页选择并保存后才展示。升级构建时沿用稳定的条目 ID。只有目标属于该服务且引用唯一的区块可供编排。

## 读写契约

| 客户端 | Home 内部操作 | 结果 |
| --- | --- | --- |
| `registerFrontNavigation` | `navigation.home.publish` | 写入当前服务快照，成功时客户端返回 `void` |
| `listFrontNavigation` | `navigation.home.list` | 从 PostgreSQL 读取按服务名排序的完整快照，包含已撤回服务的修订号 |
| `getHomeLayout` | `navigation.home.layout` | 返回后台编辑所用的最新 `HomeLayout` |
| `saveHomeLayout` | `navigation.home.save` | 写入完整布局，返回新 `revision` 或 `error` |
| `resolveHome` | `navigation.home.resolve` | 返回前台使用的 `HomePageData`，包含站名、导航链接、有序正文和页脚 |

每个客户端的首参都是 Micro 客户端。两个写操作的第二个参数分别为 `FrontNavigation` 和 `HomeLayout`。读操作不带请求体。所有操作的末参支持 `signal`、`timeoutMs`。客户端不自动重试。写入发出后取消或超时可能已有提交，调用方可重读确认。

布局含 `revision`、`title`、`footer` 与 `blocks`。标题和段落分别用 `heading` 和 `paragraph`，文案由 `text` 提供。图片使用 `image`、`src` 和 `alt`，链接使用 `link`、`href` 和 `text`。地址允许单斜线开头的站内路径及 HTTP(S) 地址。服务区块只允许 `{ kind: 'rsc', namespace, id }`，同一引用只可出现一次。前台解析结果将引用替换为来源服务名与当前 `target`，不传管理员输入给服务区块。

正文可以包含 `{ kind: 'columns', columns: [{ width, blocks }, ...] }`，每行 2～4 栏。每个 `width` 是正数百分比，各栏合计 100%，允许浮点舍入误差。栏内的 `blocks` 只允许标题、段落、图片和链接，可以留空。服务区块始终单独占一行。保存和解析首页共用 `homeLocalBlockSchema`，已有单行区块保持原样。

非法请求和过期或冲突的发布快照返回 `INVALID_ARGUMENT`。布局保存冲突返回 `{ error: 'conflict' }`，添加未发布的服务区块返回 `{ error: 'unavailable' }`。列表或首页超过 RPC 响应上限返回 `RESOURCE_EXHAUSTED`。操作仅供内部调用，没有对应的公开 HTTP 写入口。后台保存由 Admin 独立完成鉴权和 HTTP 状态映射。

从仓库根目录运行 `pnpm --filter @9z/home-shared... build` 和 `pnpm --filter @9z/home-shared test`，集成验证见 [Home 服务](../home-server/README.md)。
