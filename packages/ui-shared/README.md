# 共享 UI

`@9z/ui-shared` 提供基于 Radix UI 的 shadcn/ui 控件、明暗主题和 Tailwind 构建入口。`components.json` 选用 `new-york`，Tailwind v4 对应[官方 New York 组件](https://ui.shadcn.com/r/styles/new-york-v4/button.json)。表单状态、页面布局和业务校验由消费页面管理。

| 导入路径 | 导出 |
| --- | --- |
| `@9z/ui-shared/avatar` | `Avatar`、`AvatarImage`、`AvatarFallback`、`AvatarBadge`、`AvatarGroup`、`AvatarGroupCount` |
| `@9z/ui-shared/button` | `Button`、`buttonVariants` |
| `@9z/ui-shared/button-group` | `ButtonGroup`、`ButtonGroupText`、`ButtonGroupSeparator` 和 `buttonGroupVariants`，用于相邻操作和计数 |
| `@9z/ui-shared/toggle` | `Toggle`、`toggleVariants` |
| `@9z/ui-shared/toggle-group` | `ToggleGroup`、`ToggleGroupItem`，用 `type` 选择单选或多选 |
| `@9z/ui-shared/progress` | `Progress` 将 `value` 与 `max` 同步到进度指示器和读屏信息，默认最大值为 100 |
| `@9z/ui-shared/aspect-ratio` | `AspectRatio` 通过 `ratio` 指定宽高比 |
| `@9z/ui-shared/button-link` | 沿用 Button 样式的原生链接 `ButtonLink` |
| `@9z/ui-shared/checkbox` | `Checkbox`，支持 `checked="indeterminate"` 半选状态 |
| `@9z/ui-shared/radio-group` | `RadioGroup` 和 `RadioGroupItem`，支持默认指示器和自定义选项内容 |
| `@9z/ui-shared/checkbox-groups` | `CheckboxGroups`、`CheckboxGroup` 类型 |
| `@9z/ui-shared/card` | `Card` 及其标题、内容、说明和动作插槽 |
| `@9z/ui-shared/select` | `Select`、`SelectTrigger`、`SelectValue`、`SelectContent`、`SelectGroup`、`SelectLabel`、`SelectItem`、`SelectSeparator`、`SelectScrollUpButton`、`SelectScrollDownButton`。触发器用 `icon`、选项用 `indicator`、内容区用 `scrollUpIcon` 和 `scrollDownIcon` 指定图标，默认沿用内置图标 |
| `@9z/ui-shared/popover` | `Popover`、`PopoverTrigger`、`PopoverContent` 等浮层插槽 |
| `@9z/ui-shared/calendar` | [New York Calendar](https://ui.shadcn.com/r/styles/new-york-v4/calendar.json) 基于 React DayPicker，提供 `Calendar`、`CalendarDayButton` 和简体中文 `zhCN`。与 Radix Popover、Select 组合使用，日期粒度与存储格式由消费页面决定 |
| `@9z/ui-shared/dialog` | `Dialog`、`DialogTrigger`、`DialogContent`、`DialogTitle` 和弹窗插槽 |
| `@9z/ui-shared/skeleton` | `Skeleton` 为待加载的内容保留位置 |
| `@9z/ui-shared/spinner` | `Spinner` 可用 `icon` 传入图标组件，保留状态语义和旋转动画 |
| `@9z/ui-shared/tabs` | `Tabs`、`TabsList`、`TabsTrigger` 和 `TabsContent` |
| `@9z/ui-shared/badge` | `Badge` |
| `@9z/ui-shared/item` | `Item`、`ItemGroup`、内容、媒体、分隔线和操作插槽 |
| `@9z/ui-shared/resizable` | `ResizablePanelGroup`、`ResizablePanel`、`ResizableHandle` 及布局类型 |
| `@9z/ui-shared/responsive-columns` | `ResponsiveColumns` 按 `widths` 分配 2～4 栏，`divided` 在并排时显示栏间分隔线，`columnsFit` 判断容器能否并排显示 |
| `@9z/ui-shared/tooltip` | `Tooltip`、`TooltipTrigger`、`TooltipContent`、`TooltipProvider` |
| `@9z/ui-shared/input` | `Input` |
| `@9z/ui-shared/input-otp` | `InputOTP`、`InputOTPGroup`、`InputOTPSlot`、`InputOTPSeparator`、`REGEXP_ONLY_DIGITS` |
| `@9z/ui-shared/form-page` | `FormPage`、`FormPageHeader`，用于 login-05 风格的单栏页面和标题区。可通过 `siteName` 在图标旁显示站名 |
| `@9z/ui-shared/input-group` | `InputGroup`、`InputGroupAddon`、`InputGroupButton`、`InputGroupText`、`InputGroupInput`、`InputGroupTextarea` |
| `@9z/ui-shared/textarea` | `Textarea` |
| `@9z/ui-shared/field` | `FieldGroup`、`Field`、`FieldLabel`、`FieldDescription`、`FieldError` |
| `@9z/ui-shared/alert` | `Alert`、`AlertTitle`、`AlertDescription`、`AlertAction` |
| `@9z/ui-shared/alert-dialog` | `AlertDialog`、`AlertDialogTrigger`、`AlertDialogContent`、`AlertDialogHeader`、`AlertDialogTitle`、`AlertDialogDescription`、`AlertDialogFooter`、`AlertDialogCancel`、`AlertDialogAction`、`AlertDialogMedia`、`AlertDialogOverlay`、`AlertDialogPortal` |
| `@9z/ui-shared/breadcrumb` | `Breadcrumb`、`BreadcrumbList`、`BreadcrumbItem`、`BreadcrumbLink`、`BreadcrumbPage`、`BreadcrumbSeparator` |
| `@9z/ui-shared/collapsible` | `Collapsible`、`CollapsibleTrigger`、`CollapsibleContent` |
| `@9z/ui-shared/dropdown-menu` | `DropdownMenu`、`DropdownMenuTrigger`、`DropdownMenuContent`、`DropdownMenuGroup`、`DropdownMenuItem`、`DropdownMenuLabel`、`DropdownMenuSeparator` |
| `@9z/ui-shared/empty` | `Empty`、`EmptyMedia`、`EmptyDescription` |
| `@9z/ui-shared/pagination` | `Pagination`、`PaginationContent`、`PaginationItem`、`PaginationLink` |
| `@9z/ui-shared/separator` | `Separator` |
| `@9z/ui-shared/sheet` | `Sheet`、`SheetContent`、`SheetTitle`、`SheetClose` |
| `@9z/ui-shared/sidebar-cookie` | `readSidebarOpen(cookie)` 供服务端与浏览器读取桌面侧栏的偏好。仅 `sidebar_state=false` 表示收起，缺省时展开。 |
| `@9z/ui-shared/sidebar` | `SidebarProvider`、`Sidebar`、`SidebarTrigger`、`SidebarRail`、`SidebarInset`、菜单、分组和 `useSidebar` |
| `@9z/ui-shared/site-header` | `SitePageHeader` 组合站名、导航和账号入口，按 `currentPath` 标记当前页。`siteNavigationItems(links)` 为站点导航和后台快捷菜单统一添加「首页」首项。`SiteAvatar` 在头像缺失或加载失败时显示用户图标。`SiteHeader` 按容器宽度呈现导航，支持 `newTab`。子元素可放置站名 `SiteBrand` 或编辑控件，`account` 插槽支持 `SiteAccountLink` 和 `SiteMemberMenu`。前台和后台共用 `MemberMenuContent` 下拉面板和 `MemberIdentity` 账号信息。 |
| `@9z/ui-shared/site-intro` | `SiteIntro` 排版首节标题和子内容。`SiteIntroTitle` 的 `inline` 模式用于可双击编辑的标题。 |
| `@9z/ui-shared/site-icon` | `SiteIcon` 是全站唯一项目图标。表单标题、后台站点菜单和浏览器标签页共用此入口。 |
| `@9z/ui-shared/switch` | `Switch` |
| `@9z/ui-shared/table` | `Table`、`TableHeader`、`TableBody`、`TableFooter`、`TableRow`、`TableHead`、`TableCell`、`TableCaption` |
| `@9z/ui-shared/tailwind.css` | 站点使用的 Tailwind v4 层、utilities 和共享主题 |
| `@9z/ui-shared/theme.css` | Tailwind v4 的主题输入 |
| `@9z/ui-shared/build-tailwind` | 供服务构建脚本调用的 `buildTailwind({ root, input, output })` |

触发器已有按钮或链接时用 `asChild` 合并到同一个可交互元素，如 `<DialogTrigger asChild><Button>编辑</Button></DialogTrigger>`。确认框的 `AlertDialogCancel` 默认获得焦点。异步操作需要失败后保留弹窗时，在 `AlertDialogAction` 的点击回调里调用 `event.preventDefault()`，再根据请求结果控制 `open`。

在消费页面的 Tailwind 样式中加入 `@import '@9z/ui-shared/tailwind.css';`，用 `@source` 注册本包的页面源码，并为使用共享颜色的区域设置 `data-ui-theme="site"`。站点主题在同一元素上加 `dark` 类启用深色语义变量。后台外壳使用 `data-ui-theme="control"`。菜单、弹窗等通过 Portal 挂到主题外时，给内容节点应用相同的主题。共享入口扫描包里构建后的组件样式，并沿用站点禁用 Preflight 的设置。React 和 React DOM 使用宿主版本。

`buildTailwind()` 使用消费包开发依赖中的 `@tailwindcss/cli`。`root` 为消费包的绝对目录，`input` 和 `output` 可使用该目录下的相对路径。工具会创建输出目录并生成压缩后的样式表。

构建用 `pnpm --filter @9z/ui-shared build`，再运行 `pnpm --filter @9z/ui-shared typecheck` 和 `pnpm --filter @9z/ui-shared test`。测试使用包的公开导出验证控件、表单语义和主题文件。

`CheckboxGroups` 为受控组件，接收 `groups`、`value`、`onChange` 和可选的 `disabled`。总选择框和每组选择框根据当前选中项显示半选或全选，收起后保留勾选。页面自行决定初始值和提交。
