# 首页共享协议

- `src/index.ts` 提供 Home 的服务名、Micro 方法、发布协议、布局读写和首页解析客户端。HOM 编解码、服务名与 RSC 目标格式复用 `@9z/gateway-shared`。
- `src/home-layout.ts` 是浏览器可用的纯数据契约，供后台表单和服务边界校验。RSC 引用只有服务名和区块 ID。基础内容不接受 HTML 或渲染参数。
- 发布方、Admin 和 Gateway 使用本包的公开入口。数据库、缓存和业务修订规则由 `home-server` 管理。
- 变更协议时同步更新消费方、[使用说明](README.md) 和 `test/home.test.ts`，通过根目录 `pnpm test` 验证。
