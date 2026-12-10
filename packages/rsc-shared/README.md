# @9z/rsc-shared

共享 RSC 提供方发布清单，以及供服务打包时选择已发布产物的工具。发布文件包含 `service` 和 `directory`，其中 `directory` 是相对于清单文件的 `rsc/<buildId>`。

- 提供方通过 `writeRscPublication()` 写入构建完成的产物引用，通过 `readRscPublication()` 读取当前发布，必要时校验服务归属。
- 页面服务通过 `loadPublishedRscEntry()` 加载已发布的渲染器，校验服务和页面入口，并取得对应的渲染目标。
- 服务的 `prepack` 调用 `prepareRscPublicationPack()`，先校验发布产物，再原子更新 `rsc/.npmignore` 的打包选择。
- Gateway 构建读取提供方清单后生成独立的本地挂载清单。页面、构建标识、部署目录和服务启动仍由各消费方维护。

使用 `pnpm --filter @9z/rsc-shared test` 验证清单契约。`pnpm test` 同时覆盖 Gateway 挂载和服务归档。
