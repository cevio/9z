# @9z/configs-shared

供微服务声明、发布和订阅管理员可编辑的业务配置。底层使用 Ainess Micro 及 `@ainess/config-center-shared` 的流编码，目标服务固定为 `configs`。部署用 YAML 仍由 `config-center` 提供，两者各有独立的版本和订阅。

## 发布配置

在所属业务模块中声明定义。每份定义的 `namespace` 使用 Registry 服务名，`key` 在该服务内唯一。一个服务可有多份配置。来源名、摘要、字段分组和显示顺序都由提供方给出。表单使用字段声明顺序，`group` 控制分节，`full` 让字段独占一行。

```ts
import { defineConfigs, field } from '@9z/configs-shared/definition'

export const reading = defineConfigs({
  namespace: 'blog',
  key: 'reading',
  publisher: '博客',
  title: '阅读',
  description: '每页文章数',
  definitionRevision: 1,
  shared: ['pageSize'],
  fields: {
    pageSize: field.integer({ label: '每页文章数', group: '阅读', options: [6, 10, 12], default: 10 }),
  },
})
```

示例只展示单个字段。博客实际定义见 [博客配置](../blog-server/src/protocol/configs.ts)。支持 `text`、`integer`、`choice`、`boolean`、`tags`、`links`。文本可选择 URL、站内外链接、邮箱、日期、年份或多行输入。服务端用同一份定义检查默认值及整组提交。配置定义只含可序列化数据。

1. 在服务的 `plugins` 添加 `use(configProvider([reading]))`，Controller 装配及使用配置的 Model 声明 `businessConfigs` 注入。
2. 在服务的 `src/controllers/configs/describe.rpc.ts` 导出 `export { describeConfigs as default } from '@9z/configs-shared'`。配置服务会按 Registry 登记的地址回查各副本。
3. 在 `entries` 的 `use(microListener)` 之后加 `use(publishBusinessConfigs)`。插件在后台发布并订阅各组，启动不等待自身 RPC。首次同步前读取声明的默认值。使用 `ctx.businessConfigs.read(reading)` 取得该实例的当前快照，按请求读取一次，勿修改返回对象。服务停止时取消订阅和重试。
4. `shared` 声明可通过 Micro 订阅的字段，内置插件也只同步这些字段。需要在实例上生效的字段应列入其中。管理员可见完整表单，凭据和部署信任来源留在部署配置中。

## 单独订阅

在需要跨服务复用时，从提供方的共享包导入定义。只请求实际消费的字段。

```ts
import { subscribeConfigs } from '@9z/configs-shared'
import { site } from '@9z/home-shared/site'

const task = subscribeConfigs(ctx.micro, site, {
  fields: ['name', 'icpNumber'],
  signal,
  onChange(next, revision) {
    renderSettings.replace(next, revision)
  },
  onError(error) {
    ctx.logger.warn(error)
  },
})
```

由宿主持有 `task`，使用所属生命周期的 `signal`，清理时取消并等待任务结束。需要自行安排发布时，`await publishConfigs(ctx.micro, definition, { signal })` 只执行一次发布。

每条流限一组，路径为 `[key, field]`。省略 `fields` 时订阅定义的全部共享字段。定义尚未发布时，服务端通过心跳保持连接。登记提交后，订阅方在同一条流上收到完整投影，随后串行应用。相同内容、重复或倒序版本不会再次调用回调。跳号或断线直接采用最新快照，中间版本可以合并。回调应幂等，成功后才推进版本。回调抛错时保留上次成功值，调用 `onError` 并重连。临时断流时按 100 毫秒至 5 秒退避。非法字段和错误快照会终止任务。取消会中止网络、停止重试，正在执行的回调可通过同一个信号自行取消。

执行 `pnpm --filter @9z/configs-shared... build`、`pnpm --filter @9z/configs-shared test`。真实双实例、权限、浏览器及恢复测试见 [配置服务](../configs-server/README.md)。
