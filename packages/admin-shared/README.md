# `@9z/admin-shared`

微服务使用本包向 `control` 发布后台导航。发布方提供已装配的 Ainess `ctx.micro`。

```ts
import { listAdminNavigation, registerAdminNavigation } from '@9z/admin-shared'

await registerAdminNavigation(ctx.micro, {
  namespace: 'blog',
  revision: 1,
  entries: [{ id: 'posts', title: '文章管理', path: 'posts', group: '内容', order: 10 }],
})

const snapshots = await listAdminNavigation(ctx.micro)
```

| 字段 | 含义 |
| --- | --- |
| `namespace` | Registry 服务名，区分大小写 |
| `revision` | 发布方维护的递增修订号 |
| `entries` | 本次完整快照，条目 ID 在服务内唯一。空数组撤回该服务的导航条目 |
| `entries[].path` | 非空的服务内原始相对路径。例如服务 `blog` 的 `posts/drafts` 对应 `/blog/posts/drafts` |
| `entries[].order`、`group`、`permission` | 可选的排序、分组和权限标识。当前保留 `permission` 字段，资源权限由对应业务服务校验 |

`registerAdminNavigation()` 调用 `~.navigation.publish`，成功返回 `void`。相同修订号和内容可重试。较旧修订号或同修订号的不同内容返回 RPC `INVALID_ARGUMENT`。

`listAdminNavigation()` 调用 `~.navigation.list`，返回已提交的快照和保留修订号的撤回记录。两个函数均接受 Ainess Micro 调用选项，包括 `signal` 和 `timeoutMs`。`adminNavigationSchema`、类型和编解码函数供发布方与接收方共用。

站点通过 `@9z/admin-shared/layout` 为服务端渲染和浏览器装配同一控制台布局。

在仓库根目录运行 `pnpm test` 验证协议和真实接收端。
