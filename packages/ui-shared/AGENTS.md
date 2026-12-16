# UI Shared

- 本包维护站点共享的 shadcn/ui 控件和明暗主题。`src/components/` 保存按职责拆分的 Radix UI 组件，采用 New York 风格，消费方通过包的公开子路径导入。`src/styles/theme.css` 维护共享语义颜色和圆角，`src/styles/tailwind.css` 提供站点共用的 Tailwind 构建入口。消费方通过已导出的样式路径引入，再注册本包的页面源码。
- `components.json` 选择 `new-york`，Tailwind v4 对应官方 `new-york-v4` registry。使用 `asChild` 组合触发器和链接，确保子组件传递 props 和 ref。保持主题作用域，传送到外层的浮层内容需指定所属主题。生成的本地模块引用沿用 NodeNext 的 `.js` 扩展名。
- 页面布局、显示文案、字段验证和提交流程由消费包维护。同步上游控件时保留有用的交互、样式与无障碍语义，采用仓库 ESM 和 Biome 约定。
- 本包复用宿主的 React 和 React DOM，由消费者的 Tailwind 构建生成样式。通过包导出验证控件标记、主题文件及打包内容。
