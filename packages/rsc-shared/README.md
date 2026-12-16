# @9z/rsc-shared

页面服务通过自己的 npm 包提供页面构建。Gateway 使用 Ainess Registry 发现实例，按请求中的 `moduleId` 和 `buildId` 加载精确版本。部署无需共享 RSC 卷、独立发布命令、npm 在线下载、Redis 索引或签名密钥。

`@9z/rsc-shared/resolver` 的 `listRscBuilds(discovery, moduleId, signal)` 查询 Registry 并对每个实例执行 `rsc.artifact.describe`，在 5 秒预算内返回去重的构建 ID 集合。无实例时返回空集合，任一实例无法确认时抛出 `UNAVAILABLE`，调用方取消会终止检查。服务自行根据完整结果判断部署切换时机。

## 构建与装配

1. 用 `buildRscModule()` 独立构建页面。`writeRscPublication()` 原子写入 `dist/rsc-publication.json`。`service` 是服务名，`directory` 是相对清单的 `rsc/<buildId>`。`readRscPublication()` 验证格式，`loadPublishedRscBuild()` 检查模块、构建和指定入口。
2. 从工作区根目录执行 `pnpm build`。各包的 `prepack` 调用 `prepareRscPublicationPack()`，校验产物并更新 `dist/rsc/.npmignore`。发布前用 `pnpm --filter @9z/blog-server pack` 等命令核对清单、单一构建和 Controller。部署时安装对应 npm 包，执行其服务命令。
3. 视图服务通过 `new URL('../rsc-publication.json', import.meta.url)` 定位清单。在 `defineService` 的 `setup` 中调用 `loadPublishedRscProvider(file, { service, signal }, create)`。共享包只加载一次构建，调用 `create(entry)` 创建视图服务的 API。`entry(entryId)` 返回 `{ target, render }`，缺少指定入口会阻止启动。实例运行期间包内文件保持只读，重发不同内容必须使用新的构建 ID。
4. 在 `publicHOMControllers` 的 `inject` 中声明视图服务。`@9z/rsc-shared` 将两个内部方法绑定到上一步返回的 API，装配器在 Micro 开始监听前自动收集。两个方法与渲染器使用同一份构建，不进入 `hom.list`。启动时不会向 Gateway 推送文件。仅加载单个本地入口时可以用 `loadPublishedRscEntry()`，它不提供 RPC。

以 [Blog 视图服务](../blog-server/src/services/blog-view.service.ts) 为例，[应用装配](../blog-server/src/app.ts) 已声明 `blogView`，服务只需选择自己的页面入口。

```ts
const view = defineService('blogView', {
  setup(_ctx, { signal }) {
    return loadPublishedRscProvider(publicationFile, { service: blog, signal }, entry => ({
      lines: entry(linesEntry),
      manage: entry(manageEntry),
      latestPosts: entry(latestPostsEntry),
    }))
  },
})
```

重复声明同名 RPC 会阻止启动。Blog 的 `rsc.render` 负责渲染首页的最新日志区块，仍由 Blog 声明。

## 内部接口

| 方法 | 输入 | 输出 |
| --- | --- | --- |
| `rsc.artifact.describe` | 空请求 | Unary JSON，含协议版本 `version=1`、`moduleId`、`buildId`、清单字节数 `manifestSize`、文件总字节数 `size` 和清单的十六进制 `sha256` |
| `rsc.artifact.pull` | JSON 对象，只接收 `moduleId` 和 `buildId` | ServerStream。先发 Ainess 解析后重新序列化的 UTF-8 JSON 清单，随后按 `files` 顺序逐文件发送原始内容。各帧不跨文件，最大为 `rpcPayloadLimit()`，空文件不占帧 |

输入错误返回 `INVALID_ARGUMENT`，请求的版本不在当前实例时返回 `NOT_FOUND`。调用方无法指定磁盘路径。清单内含每个文件的长度和 SHA-256。接收端通过 Ainess 解析相对路径与资源声明，校验版本、运行时、总大小、逐文件长度、摘要和流结束位置。宿主只提供清单标记为公开的资源。服务端入口和 SSR 文件不经公网 HTTP 分发。

## Gateway 读取与停机

`@9z/rsc-shared/resolver` 的 `createRscResolver({ directory, discovery })` 由宿主装配。`resolve(target)` 按模块与版本复用并发任务和成功结果。进程重启后先通过 `openRscArtifact()` 校验本机缓存。未命中时从 Registry 查询服务实例，在同一条 RPC 连接上描述和拉取。每个候选最多尝试一次，连接和描述共用 5 秒预算，整次远程查找与拉取共用 30 秒。一个请求放弃等待不会中断其他调用方。下载失败不会缓存错误，`close()` 取消未完成的拉取、清理临时目录并关闭 Micro 客户端。

缓存写入同级临时目录，完整接收并校验后再原子改名。竞争写入时复验已存在的清单，禁止覆盖不同内容。页面已有 Flight 时直接消费该流。首页服务区块使用 `renderer(target)` 调用匹配构建的 `rsc.render`，路由按版本隔离。找不到构建时 `resolve` 返回 `undefined`。对外 HTTP 状态、旧页面手动刷新与缓存目录见 [Gateway RSC 发布](../gateway-server/README.md#rsc-发布)。

部署信任内部 Registry、Micro 通道、服务安装包和缓存目录。能发布或冒充服务的主体可以提供在 Gateway 进程执行的 SSR 模块。摘要由同一服务提供，用于检测数据损坏。请限定服务注册、网络访问和本地目录写入权限。

## 验证

运行 `pnpm --filter @9z/rsc-shared test` 验证发布清单、自动挂载与卸载、内部接口可见性、流式传输、中断清理、冲突和副本选择。根目录 `pnpm test` 另含 Gateway、真实页面服务及浏览器用例，隔离数据库设置见各服务说明。
