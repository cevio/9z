# RSC 发布与分发

- `src/publication.ts` 维护发布清单、渲染器和打包选择。页面服务拥有模块标识与入口，使用包内清单一次绑定渲染器和内部产物接口。
- `src/artifacts.ts` 维护 `rsc.artifact.describe` 和 `rsc.artifact.pull` 的内部 Micro 契约。`loadPublishedRscProvider` 将两个方法绑定到视图服务返回的 API。应用在 `publicHOMControllers` 的 `inject` 中声明该服务，监听前自动挂载。不得手写这两个 RPC 文件或加入公开 HOM 清单。只加载本地入口时使用 `loadPublishedRscEntry`。
- `src/resolver.ts` 从 Registry 选择匹配版本的副本并管理并发、取消、Micro 客户端和缓存生命周期。`listRscBuilds` 核实全部在线副本的构建，部署切换决策由调用方负责。`src/cache.ts` 处理传输完整性、临时目录、原子发布和 Ainess 产物复验。Gateway 决定本站缓存位置和 SSR 依赖解析。
- 从包公开入口验证完整传输、跨版本选择、校验失败、并发和关闭。运行 Gateway、用户中心和 Blog 的集成测试。逐包检查实际归档中的发布清单和 `dist/rsc/`，只保留该服务清单指定的构建。Gateway 只包含本地首页构建。
