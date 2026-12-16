# `@9z/admin-shared`

`@9z/admin-shared/pagination` 提供后台列表输入校验。服务使用 `adminPagination` 组合业务筛选，`page` 从 1 开始，`limit` 范围 1 至 100，默认每页 20 条。已有每页条数配置的服务可以用 `adminPageSize.optional()` 覆盖 `limit`，省略时从所属领域读取配置。

微服务使用本包向 `control` 发布后台导航。发布方提供已装配的 Ainess `ctx.micro`。

```ts
import { listAdminNavigation, registerAdminNavigation } from '@9z/admin-shared'

await registerAdminNavigation(ctx.micro, {
  namespace: 'blog',
  revision: 1,
  entries: [
    { id: 'overview', title: '博客概览', path: 'overview', order: 10, icon: 'layout-grid' },
    {
      id: 'content',
      title: '内容管理',
      order: 20,
      icon: 'file-text',
      children: [
        { id: 'posts', title: '文章管理', path: 'posts', order: 10 },
        { id: 'comments', title: '评论管理', path: 'comments', order: 20 },
      ],
    },
  ],
})

const snapshots = await listAdminNavigation(ctx.micro)
```

| 字段 | 含义 |
| --- | --- |
| `namespace` | Registry 服务名，区分大小写 |
| `revision` | 发布方维护的递增修订号 |
| `entries` | 本次完整快照。空数组撤回该服务的导航条目 |
| `id`、`title` | 菜单项的稳定 ID 和显示名称。一级和二级条目的 ID 在同一服务快照内统一去重 |
| `path` | 链接的服务内原始相对路径。例如服务 `blog` 的 `posts/drafts` 对应后台地址 `/control/blog/posts/drafts` |
| `children` | 一级分组的子链接，至少包含一项。一级条目在 `path` 和 `children` 中填写一项，二级条目填写 `path` |
| `order` | 可选整数，同级按升序排列，默认值为 `0` |
| `icon` | 一级链接和分组可选的图标名称。未提供或 Admin 未识别名称时显示该项的默认图标 |

`registerAdminNavigation()` 调用 `navigation.publish`，成功返回 `void`。相同修订号和内容可重试。较旧修订号或同修订号的不同内容返回 RPC `INVALID_ARGUMENT`。

发布含 `icon` 的快照前，先升级所有 Admin 副本及读取该快照的服务。旧版契约会拒绝该字段，升级后的读写方可以处理已有的无图标快照。

`listAdminNavigation()` 调用 `navigation.list`，返回已提交的快照和保留修订号的撤回记录。两个内部方法均接受 Ainess Micro 调用选项，包括 `signal` 和 `timeoutMs`。`adminNavigationSchema`、类型和编解码函数供发布方与接收方共用。

控制台布局和导航渲染由 [`admin-server`](../admin-server/README.md) 提供，随后台页面的 Flight 一起传输。

`adminPagePath(namespace, path)` 将服务名和服务内页面路径组合为 `/control/{namespace}/{...paths}`，供侧栏和后台页面生成链接。

在仓库根目录运行 `pnpm test` 验证协议和真实接收端。
