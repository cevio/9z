# 9z 服务管理

`@9z/cli` 提供 `9z` 命令。每个服务版本安装到本机独立目录，PM2 直接运行该服务已有的 bin。
生产环境与开发环境共用服务启动入口。Registry 由运维单独启动，服务自己通过 Ainess 加载环境文件。

## 运行条件

- Node.js 版本满足本包和目标服务的 `engines.node`，`npm` 和 `pm2` 可从 PATH 执行。
- 使用同一个系统用户和 PM2 实例执行命令。npm 源和访问权限沿用 npm 配置。
  安装前，服务包及其依赖需要已在对应源上可用。仓库中标记为 `private` 的工作区包不会自动发布。
- 环境文件默认是 `~/.registry/.env`。用 `--env-file <path>` 指定其他文件，相对路径按发起命令时的工作目录解析。
  CLI 保存路径，文件内容由服务加载。

在仓库根目录执行 `pnpm build` 后可用 `node -- packages/cli/dist/cli.js --help` 查看帮助。
安装 CLI 的 npm 包后可直接使用 `9z`。

## 初始化与更新配置

```sh
9z setup
9z setup --env-file ./production.env
```

首次部署时，在配置中心所在机器上以运行配置中心的系统用户执行 `9z setup`，选择 **一键初始化**。

1. CLI 对照服务清单，只为缺少的服务查询 npm 版本。确认安装计划后逐个安装和校验，已安装的服务保持原版本和环境文件路径。
2. 依次填写缺少的 Registry、TypeORM 和 Redis 配置，统一确认保存。已有文件按整份跳过，即使为空或缺少字段也不会改写。
3. CLI 按顺序调用支持配置的服务命令 `setup --init`。各服务只在自己的 YAML 不存在时询问配置，分别预览并确认。

中途失败或取消时，已校验安装的服务和已保存的文件会保留。重新选择一键初始化可以继续。初始化完成后，先确保独立的 Registry 可用，再用 `9z start` 启动服务。升级已有安装使用 `9z update`。

选择 **更新配置** 可同时编辑多个全局配置和已安装服务的配置。用方向键移动，空格切换，回车确认。
此模式不查询 npm、不安装或升级服务。普通服务节点可以只选 Registry。

### 全局配置

| 分组 | 文件 | 配置内容 |
| --- | --- | --- |
| Registry | `~/.registry/.env` | `REGISTRY_HOST` 和 `REGISTRY_PORT`，默认 `127.0.0.1:9900` |
| TypeORM | `~/.registry/configs/typeorm.config.yaml` | PostgreSQL 地址、端口、用户名、密码、数据库和 schema |
| Redis | `~/.registry/configs/redis.config.yaml` | 单节点地址、端口和密码，或集群启动节点和密码 |

`--env-file` 指定 Registry 环境文件的位置，也会作为本次新安装服务的环境文件路径。YAML 始终写入本机 Ainess 默认配置目录。写入 Registry 变量前，CLI 会排除配置中心的 YAML、服务安装清单和回滚点，防止误覆盖。
如果配置中心使用自定义目录，需要将文件部署到它实际读取的目录。命令不依赖 Registry、配置中心或 PM2 在线。

- TypeORM 每次选中保存时均写入 `type: postgres` 和 **`synchronize: true`**，包括原值为 `false` 时。
  启动服务时 TypeORM 会根据实体同步表结构。确认保存前请核对目标数据库和 schema。已有的连接 URL 采用隐藏输入。
- Redis 集群启动节点用逗号分隔，例如 `cache-1:6379,cache-2:6379,[::1]:6380`。
  集群密码保存到 `clusterOptions.redisOptions.password`。切换模式会清除不兼容的连接字段。
- 更新时回填当前配置，保存前展示原值和新值。密码留空保留原值，输入和摘要均隐藏密码。
  每个变更文件单独原子写入，权限为 `0600`。未选择的文件和内容未变化的文件保持原样。
- 保存不会启动或重启进程。环境文件在服务下次启动时加载，配置中心可能向在线服务推送 YAML 变化。
  Ainess 不会在线切换开启了 `synchronize` 的数据源，修改 TypeORM 配置后需要重启相关服务。
  `deploy rollback` 不会恢复这些文件的内容。

### 服务专属配置

要直接编辑一个服务，执行下列对应命令。缺少目标服务时，确认后只安装该包及其依赖。已安装时直接使用安装清单记录的目标版本，更新待重启时也使用新版本。

```sh
9z setup @9z/gateway-server
9z setup @9z/user-center-server
9z setup @9z/media-server
9z setup @9z/auth-center-server
```

`9z` 读取服务版本的 `package.json`，只向声明了 `"9z": { "setup": true }` 的包转发配置命令、终端输入输出和退出状态。
未声明能力的服务在批量配置时跳过，直接指定时会提示不支持。服务命令只维护本机 `~/.registry/configs/` 下自己的 YAML，不读取启动环境文件。也可以直接运行服务 bin，例如 `gateway-server setup`。

Gateway、用户中心和媒体服务首次启动前需要各自的 YAML。授权中心只在跨子域共享会话时需要配置。字段、默认值和生效条件见各服务 README。配置调整不会随版本回滚。

## 安装与运行

```sh
9z install
9z install @9z/blog-server --start
9z start @9z/blog-server --env-file ./production.env
9z status
pm2 list
9z logs @9z/blog-server
9z stop @9z/blog-server
9z uninstall @9z/blog-server
```

- `install` 提供尚未安装服务的多选列表。指定包时可用完整名称或精确版本，例如 `@9z/blog-server@1.2.3`。
  省略版本会先查询 npm 的 `latest`。确认计划后按精确版本安装，跳过 npm 生命周期脚本，校验包、依赖、入口和已声明的 RSC 产物。
- `start` 启动已安装服务，相同版本和环境文件下已运行的进程会保留。切换运行中的环境文件用 `restart <package> --env-file <path>`。
  批量启动或重启前先检查全部目标。指定 `--env-file` 时，逐个记录成功切换的服务，失败和未启动的服务保留原路径。
  `stop` 逆序停止服务，保留 PM2 记录。`start`、`stop`、`status` 省略包名时处理全部已安装服务。
- `restart <package>` 重启或启动指定服务。`restart` 优先切换有更新的在线服务，没有待切换版本时重启全部在线服务。
- `status` 显示版本、PM2 状态、PID 和运行时长。待切换时按「运行版本 → 目标版本」显示。
  PM2 命名空间为 `9z`，进程名使用完整 npm 包名。`pm2 list` 的 `version` 列由服务包自身的 `package.json` 提供。
  若终端过窄导致 PM2 隐藏该列，可用 `9z status`。
- `doctor` 检查本机工具、环境文件、安装产物和 PM2 进程，一项失败后继续报告其余结果。启动检查核对 PM2 版本、路径及短时间内 PID 是否稳定。业务就绪需要另行验收。
- `uninstall` 确认后删除受管进程和本机安装记录。活动回滚点需要的安装目录保留到部署完成。

## 升级与回滚

```sh
9z update --check
9z deploy start
9z update
9z deploy status
9z restart
9z status
```

检查业务运行情况后，执行 `9z deploy complete` 确认部署，或执行 `9z deploy rollback` 从本机恢复原版本、环境文件路径和运行集合。
回滚仅涉及本机包和进程。环境文件内容、数据库、上传文件和 Registry 数据均由各自的管理方维护。

`update --check` 仅显示计划。`update` 准备版本，保留现有进程。升级已安装服务时如果没有活动回滚点，CLI 自动创建一个。
普通安装和更新拒绝降级。已有回滚点不会被覆盖，回滚前先校验原版本，失败后保留回滚点供修复后重试。

本机记录位于 `~/.9z/services.json`，版本目录位于 `~/.9z/services/<包短名>/<版本>/`，
回滚点位于 `~/.9z/deploy/snapshot.json`。
