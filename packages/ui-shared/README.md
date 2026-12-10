# 共享 UI

`@9z/ui-shared` 提供站点共用的基础控件，使用 shadcn/ui 官方 `base-nova` registry 的 Base UI 版本。控件根据网站主题生成样式，表单状态和业务校验由消费页面管理。 [shadcn/ui registry](https://ui.shadcn.com/r/styles/base-nova/button.json)

| 导入路径 | 导出 |
| --- | --- |
| `@9z/ui-shared/button` | `Button`、`buttonVariants` |
| `@9z/ui-shared/button-link` | 沿用 Button 样式的原生链接 `ButtonLink` |
| `@9z/ui-shared/input` | `Input` |
| `@9z/ui-shared/input-group` | `InputGroup`、`InputGroupAddon`、`InputGroupButton`、`InputGroupText`、`InputGroupInput`、`InputGroupTextarea` |
| `@9z/ui-shared/textarea` | `Textarea` |
| `@9z/ui-shared/field` | `FieldGroup`、`Field`、`FieldLabel`、`FieldDescription`、`FieldError` |
| `@9z/ui-shared/alert` | `Alert`、`AlertTitle`、`AlertDescription`、`AlertAction` |
| `@9z/ui-shared/theme.css` | Tailwind v4 的主题输入 |
| `@9z/ui-shared/build-tailwind` | 供服务构建脚本调用的 `buildTailwind({ root, input, output })` |

在消费页面的 Tailwind 样式中加入 `@import '@9z/ui-shared/theme.css';`，并为使用共享颜色的区域设置 `data-ui-theme="site"`。主题会让 Tailwind 扫描包里构建后的组件样式。消费页面负责加载 Tailwind utilities、注册自己的源码目录并选择是否加载 Preflight。React 和 React DOM 使用宿主版本。

`buildTailwind()` 使用消费包开发依赖中的 `@tailwindcss/cli`。`root` 为消费包的绝对目录，`input` 和 `output` 可使用该目录下的相对路径。工具会创建输出目录并生成压缩后的样式表。

构建用 `pnpm --filter @9z/ui-shared build`，再运行 `pnpm --filter @9z/ui-shared typecheck` 和 `pnpm --filter @9z/ui-shared test`。测试使用包的公开导出验证控件、表单语义和主题文件。
