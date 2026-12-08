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
| `entries` | 本次完整快照，条目 ID 在服务内唯一。空数组撤回导航并停用该服务的控制台入口 |
| `entries[].path` | 服务内原始相对路径，例如 `posts/%252f`。历史条目的空路径保留在快照中，控制台只显示指向具体页面的链接 |
| `entries[].order`、`group`、`permission` | 可选的排序、分组和权限标识。当前保留权限标识供后续接入用户中心 |

`registerAdminNavigation()` 调用 `~.navigation.publish`，成功返回 `void`。相同修订号和内容可重试。较旧修订号或同修订号的不同内容返回 RPC `INVALID_ARGUMENT`。

`listAdminNavigation()` 调用 `~.navigation.list`，返回已提交的快照和保留修订号的撤回记录。两个函数均接受 Ainess Micro 调用选项，包括 `signal` 和 `timeoutMs`。`adminNavigationSchema`、类型和编解码函数供发布方与接收方共用。

在仓库根目录运行 `pnpm test` 验证协议和真实接收端。
