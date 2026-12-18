# @9z/setup-shared

供 `9z setup` 和服务包的 `setup` 命令共用。使用 Inquirer 读取输入，cli-table3 显示预览，yaml 编辑带注释的文档，`@ainess/config-center-shared` 校验命名空间与配置文档。只访问本机文件，不连接 Registry、PM2 或业务服务。

## 单文件命令

提供配置命令的服务在自己的 `package.json` 声明 `"9z": { "setup": true }`。从 `@9z/setup-shared/command` 导入 `setupCommand`，把 `setupCommand('编辑配置', () => import('./setup/index.js'))` 作为 `runServiceCli` 的第二个参数。只在执行配置命令时加载编辑器。

服务的编辑器使用运行时订阅的命名空间。目标文件为当前用户的 `~/.registry/configs/<namespace>.config.yaml`。

```ts
import { editScalar, field, setupYaml, type SetupMode } from '@9z/setup-shared'

export function setup(mode: SetupMode) {
  return setupYaml('example', async doc => {
    const value = await field('目录', doc.get('directory'))
    return [editScalar(doc, ['directory'], value, '目录')]
  }, mode)
}
```

`setup` 使用 `edit` 模式，读取现有值。`setup --init` 使用 `init` 模式，已有文件时直接跳过，不解析内容或调用编辑器。服务在初始化中取消保存时，命令以 130 退出，通知上层停止后续初始化。

`YamlEditor` 接收 yaml 的 `Document`，修改自己负责的字段，返回明确允许预览的 `[配置项, 原值, 新值]`。服务维护默认值、校验和可选分组。`editScalar` 修改普通标量并返回预览行，组合字段可用 `previewRow`。凭据使用 `secret` 隐藏输入、`setScalar` 更新，只给 `secretRow` 传入字段名、是否已有值和是否写入新值。不要把凭据放入预览或错误消息。

## 分组与保存

- `prepareYaml(namespace, edit, mode)` 读取并准备一项变更。跳过或无变化返回 `undefined`，有变化返回 `ConfigChange`，包含 `path`、`content` 和 `rows`。准备阶段不写文件。
- `confirmAndSave(changes)` 统一预览和确认。取消时不写入并返回 `false`，保存成功或无需改动时返回 `true`。确认后按顺序逐文件原子替换，文件权限为 `0600`。读取、校验和写入失败时向调用方抛错。多文件保存中途失败时，已保存的文件仍生效。
- `setupYaml(namespace, edit, mode)` 组合以上两步，省略模式时默认编辑。配置中心可能向运行中的服务推送变化。命令本身不启停服务。
- `setScalar` 更新标量并处理类型切换，`removeField` 移除指定字段并清理空分组。`yamlPath` 获取文件路径，`isYamlPath` 判断路径是否属于本机配置中心的 YAML。
- `samePath(left, right)` 判断两个路径是否指向同一文件或目录。目标尚未创建时按已有父目录和剩余文件名比较，支持通过目录软链接访问。文件读写使用 `readText(path, mode)` 和 `writeAtomic`。

## 验证

从根目录运行 `pnpm --filter @9z/setup-shared build`、`pnpm --filter @9z/setup-shared typecheck` 和 `pnpm --filter @9z/setup-shared test`。工作区的 `@9z/setup-shared/testing` 用临时 HOME 驱动构建后的命令，测试工具不随 npm 包发布。
