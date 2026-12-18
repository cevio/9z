# @9z/cli 开发指引

本包的公开入口为 `9z`，命令与部署步骤见 [README](./README.md)。

- `src/cli.ts` 装配 Commander 命令和退出码。`terminal.ts` 用 cli-table3 展示状态和计划，用 Inquirer 处理选择与确认。
- `environment.ts` 维护 Registry 环境文件的路径和更新逻辑。`setup/index.ts` 编排初始化、按选择编辑和指定包配置，调用 `@9z/setup-shared` 统一预览和保存全局配置。
  `setup/registry.ts`、`setup/typeorm.ts`、`setup/redis.ts` 各自处理对应配置。TypeORM 固定开启 `synchronize`，摘要不得输出密码或连接 URL。
  服务是否支持配置取自其安装版本的 `package.json` 中的 `9z.setup`。调用该版本的 bin 执行 `setup --init` 或 `setup`，服务包负责字段和文件。命令不触发进程启停。
- `catalog.ts` 维护候选包及批量操作顺序。`packages.ts` 负责 npm 版本解析、安装与产物校验。
  `install.ts` 供安装、更新和初始化共用，负责安装计划、确认和保存清单。初始化和单包配置仅补装缺失包，逐个记录已校验结果。编辑菜单只读取本机安装清单和包信息。
  服务包通过自己的 bin 启动。生产依赖中不引入业务服务，也不接管 Registry 进程、路由或服务订阅。
- `operations.ts` 编排安装、升级、卸载和诊断。`lifecycle.ts` 提供启动前检查和启停操作。
  `pm2.ts` 管理进程身份和外部命令，按命名空间、完整包名、版本和入口核实归属，按 PM2 数字 ID 操作。
- CLI 命令按单人顺序操作设计。各命令直接使用已读取的安装清单、回滚点和进程信息，启动后核实实际运行状态。
- `state.ts` 管理本机目录、清单和回滚点的读写。`deploy.ts` 编排回滚点的创建、完成与恢复。
  校验所有原版本后再切换，保留原来停用的服务，失败时允许再次回滚。

从仓库根目录执行 `pnpm build`、`pnpm --filter @9z/cli typecheck` 和 `pnpm --filter @9z/cli test`。
测试从编译后的命令启动，用临时 npm 源、独立的 HOME 和 PM2_HOME、临时 Registry 及现有共享启动方法验证服务。
执行 `node --test packages/cli/test/{initialize,setup}.test.ts` 在隔离 HOME 中验证补装、中断恢复、离线重跑、分组编辑、取消、权限和凭据隐藏。
检查首次启动、更新待切换、重启和回滚时的 `pm2 list` 版本列，确认其他命名空间的进程保持不变。
打包时用 `pnpm --filter @9z/cli pack --pack-destination <临时目录>`，在工作区外安装 tgz 并运行 `9z --help`。
