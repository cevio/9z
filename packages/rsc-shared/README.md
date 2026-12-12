# @9z/rsc-shared

共享 RSC 提供方发布清单及产物路径规则。服务的构建清单包含 `service` 和 `directory`，其中 `directory` 是相对于清单文件的 `rsc/<buildId>`。

- 提供方通过 `writeRscPublication()` 写入构建完成的产物引用，通过 `readRscPublication()` 读取当前发布，必要时校验服务归属。
- 页面服务通过 `loadPublishedRscEntry()` 加载已发布的渲染器，校验服务和页面入口，并取得对应的渲染目标。
- 服务的 `prepack` 调用 `prepareRscPublicationPack()`，先校验发布产物，再原子更新 `rsc/.npmignore` 的打包选择。
- `rscBuildDirectory(artifactDirectory, target)` 根据已验证的 `moduleId`、`buildId` 定位共享发布目录中的构建。

## 部署页面产物

先构建页面服务，在新实例开始提供页面前，从源码工作区调用发布命令。各发布方写入各自的模块目录，Gateway 从同一发布根目录按构建版本读取。

```sh
pnpm publish:rsc packages/user-center-server/dist/rsc-publication.json /path/to/rsc-artifacts
```

命令校验完整的 Ainess 产物、服务归属和构建 ID，将选定的目录原子发布到 `<absolute-artifact-directory>/<moduleId>/<buildId>`，并打印该路径。新发布的构建目录沿用模块目录的权限。相同产物可重发，已有发布目录中的不同内容会使发布失败。

### 共享目录权限

Gateway 账号需要遍历产物目录并读取清单及产物文件。发布会保留产物内部文件和目录的权限。部署账号和 Gateway 分开运行时，可以使用共享组，确保共享目录和发布后的文件归属于该组，并在构建和发布时使用 `umask 027` 等允许组读取文件及遍历目录的权限设置。

使用 `pnpm --filter @9z/rsc-shared test` 验证清单契约和发布命令。`pnpm test` 同时覆盖 Gateway 挂载和服务归档。
