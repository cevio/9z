# @9z/page-routing-shared

独立的作用域页面路径工具。调用方提供不含前导斜杠的相对路径，路径段保留原始编码。

- `splitScopedPagePath('catalog.v2/users/list')` 返回 `{ namespace: 'catalog.v2', path: 'users/list' }`。路径须含至少两个非空段。
- `matchesPageProviderPath('team/catalog/users/list', ['team', 'catalog'])` 返回 `true`。提供方依次匹配完整的路径前导段，且须保留至少一个页面段。

接入方负责校验其服务名、权限和页面传输。包本身使用零运行时依赖。

```sh
pnpm --filter @9z/page-routing-shared build
pnpm --filter @9z/page-routing-shared typecheck
pnpm --filter @9z/page-routing-shared test
```
