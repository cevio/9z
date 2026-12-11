# 共享 UI

`@9z/ui-shared` 提供站点共用的基础控件，使用 shadcn/ui 官方 `base-nova` registry 的 Base UI 版本。控件根据网站主题生成样式，表单状态和业务校验由消费页面管理。 [shadcn/ui registry](https://ui.shadcn.com/r/styles/base-nova/button.json)

| 导入路径 | 导出 |
| --- | --- |
| `@9z/ui-shared/avatar` | `Avatar`、`AvatarImage`、`AvatarFallback`、`AvatarBadge`、`AvatarGroup`、`AvatarGroupCount` |
| `@9z/ui-shared/button` | `Button`、`buttonVariants` |
| `@9z/ui-shared/button-link` | 沿用 Button 样式的原生链接 `ButtonLink` |
| `@9z/ui-shared/card` | `Card` 及其标题、内容、说明和动作插槽 |
| `@9z/ui-shared/input` | `Input` |
| `@9z/ui-shared/input-group` | `InputGroup`、`InputGroupAddon`、`InputGroupButton`、`InputGroupText`、`InputGroupInput`、`InputGroupTextarea` |
| `@9z/ui-shared/textarea` | `Textarea` |
| `@9z/ui-shared/field` | `FieldGroup`、`Field`、`FieldLabel`、`FieldDescription`、`FieldError` |
| `@9z/ui-shared/alert` | `Alert`、`AlertTitle`、`AlertDescription`、`AlertAction` |
| `@9z/ui-shared/alert-dialog` | `AlertDialog`、`AlertDialogTrigger`、`AlertDialogContent`、`AlertDialogHeader`、`AlertDialogTitle`、`AlertDialogDescription`、`AlertDialogFooter`、`AlertDialogCancel`、`AlertDialogAction`、`AlertDialogMedia`、`AlertDialogOverlay`、`AlertDialogPortal` |
| `@9z/ui-shared/breadcrumb` | `Breadcrumb`、`BreadcrumbList`、`BreadcrumbItem`、`BreadcrumbLink`、`BreadcrumbPage`、`BreadcrumbSeparator` |
| `@9z/ui-shared/collapsible` | `Collapsible`、`CollapsibleTrigger`、`CollapsibleContent` |
| `@9z/ui-shared/dropdown-menu` | `DropdownMenu`、`DropdownMenuTrigger`、`DropdownMenuContent`、`DropdownMenuGroup`、`DropdownMenuItem`、`DropdownMenuLabel`、`DropdownMenuSeparator` |
| `@9z/ui-shared/empty` | `Empty`、`EmptyDescription` |
| `@9z/ui-shared/pagination` | `Pagination`、`PaginationContent`、`PaginationItem`、`PaginationLink` |
| `@9z/ui-shared/separator` | `Separator` |
| `@9z/ui-shared/sheet` | `Sheet`、`SheetContent`、`SheetTitle`、`SheetClose` |
| `@9z/ui-shared/sidebar` | `SidebarProvider`、`Sidebar`、`SidebarTrigger`、`useSidebar` |
| `@9z/ui-shared/switch` | `Switch` |
| `@9z/ui-shared/table` | `Table`、`TableHeader`、`TableBody`、`TableFooter`、`TableRow`、`TableHead`、`TableCell`、`TableCaption` |
| `@9z/ui-shared/tailwind.css` | 站点使用的 Tailwind v4 层、utilities 和共享主题 |
| `@9z/ui-shared/theme.css` | Tailwind v4 的主题输入 |
| `@9z/ui-shared/build-tailwind` | 供服务构建脚本调用的 `buildTailwind({ root, input, output })` |

在消费页面的 Tailwind 样式中加入 `@import '@9z/ui-shared/tailwind.css';`，用 `@source` 注册本包的页面源码，并为使用共享颜色的区域设置 `data-ui-theme="site"`。共享入口扫描包里构建后的组件样式，并沿用站点禁用 Preflight 的设置。React 和 React DOM 使用宿主版本。

`buildTailwind()` 使用消费包开发依赖中的 `@tailwindcss/cli`。`root` 为消费包的绝对目录，`input` 和 `output` 可使用该目录下的相对路径。工具会创建输出目录并生成压缩后的样式表。

构建用 `pnpm --filter @9z/ui-shared build`，再运行 `pnpm --filter @9z/ui-shared typecheck` 和 `pnpm --filter @9z/ui-shared test`。测试使用包的公开导出验证控件、表单语义和主题文件。
