import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { Alert, AlertDescription, AlertTitle } from '@9z/ui-shared/alert'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@9z/ui-shared/alert-dialog'
import { Avatar, AvatarFallback } from '@9z/ui-shared/avatar'
import { Button } from '@9z/ui-shared/button'
import { Checkbox } from '@9z/ui-shared/checkbox'
import { ButtonLink } from '@9z/ui-shared/button-link'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@9z/ui-shared/dropdown-menu'
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from '@9z/ui-shared/field'
import { FormPage, FormPageHeader } from '@9z/ui-shared/form-page'
import { Input } from '@9z/ui-shared/input'
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from '@9z/ui-shared/input-group'
import { InputOTP, InputOTPGroup, InputOTPSeparator, InputOTPSlot } from '@9z/ui-shared/input-otp'
import { Separator } from '@9z/ui-shared/separator'
import { Sidebar, SidebarMenuButton, SidebarMenuSubButton, SidebarProvider } from '@9z/ui-shared/sidebar'
import { readSidebarOpen } from '@9z/ui-shared/sidebar-cookie'
import { Switch } from '@9z/ui-shared/switch'
import { Textarea } from '@9z/ui-shared/textarea'
import { createElement, Fragment } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

test('the shared progress bar exposes the same progress to readers and the indicator', async () => {
  const { Progress } = await import('@9z/ui-shared/progress')
  const html = renderToStaticMarkup(createElement(Progress, { value: 1, max: 4, 'aria-label': '上传' }))
  assert.match(html, /role="progressbar"/u)
  assert.match(html, /aria-valuenow="1"/u)
  assert.match(html, /aria-valuemax="4"/u)
  assert.match(html, /translateX\(-75%\)/u)
})

test('shared single selection and grouped buttons preserve their accessible states', async () => {
  const { ToggleGroup, ToggleGroupItem } = await import('@9z/ui-shared/toggle-group')
  const { ButtonGroup, ButtonGroupText } = await import('@9z/ui-shared/button-group')
  const { AspectRatio } = await import('@9z/ui-shared/aspect-ratio')
  const html = renderToStaticMarkup(
    createElement(
      Fragment,
      null,
      createElement(
        ToggleGroup,
        { type: 'single', defaultValue: 'a', variant: 'outline' },
        createElement(ToggleGroupItem, { value: 'a' }, 'A'),
        createElement(ToggleGroupItem, { value: 'b', disabled: true }, 'B'),
      ),
      createElement(ButtonGroup, { 'aria-label': '翻页' }, createElement(ButtonGroupText, null, '1 / 2')),
      createElement(AspectRatio, { ratio: 2 }),
    ),
  )
  assert.match(html, /<button[^>]*aria-checked="true"[^>]*>A/u)
  assert.match(html, /<button[^>]*disabled=""[^>]*>B/u)
  assert.match(html, /data-slot="button-group"/u)
  assert.match(html, /data-slot="aspect-ratio"/u)
  const spaced = renderToStaticMarkup(
    createElement(ToggleGroup, { type: 'single', spacing: 2, style: { maxWidth: '100%' } }),
  )
  assert.match(spaced, /--gap:2/u)
  assert.match(spaced, /max-width:100%/u)
})

test('the shared calendar exposes the selected day through the site button', async () => {
  const { Calendar, zhCN } = await import('@9z/ui-shared/calendar')
  const selected = new Date(2000, 1, 29)
  const html = renderToStaticMarkup(
    createElement(Calendar, { mode: 'single', selected, defaultMonth: selected, locale: zhCN }),
  )
  assert.match(html, /data-slot="calendar"/u)
  assert.match(html, /<button[^>]+data-slot="button"[^>]+data-selected-single="true"/u)
})

test('FormPage shares the site layout and accepts header content and the consumer width', () => {
  const html = renderToStaticMarkup(
    createElement(
      FormPage,
      { className: 'max-w-md' },
      createElement(FormPageHeader, { id: 'title', siteName: '测试站点', title: '标题' }, '说明'),
    ),
  )
  assert.match(html, /<main\b[^>]*data-ui-theme="site"/u)
  assert.match(html, /\bmax-w-md\b/u)
  assert.doesNotMatch(html, /\bmax-w-sm\b/u)
  assert.match(html, /lucide-gallery-vertical-end/u)
  assert.match(html, />测试站点</u)
  assert.match(html, /<h1\b[^>]*id="title"[^>]*>标题<\/h1>/u)
  assert.match(html, /data-slot="field-description"[^>]*>说明<\/p>/u)
})

test('InputOTP groups slots around one native input and preserves leading zeros', () => {
  const group = (start: number) =>
    createElement(InputOTPGroup, null, ...[start, start + 1].map(index => createElement(InputOTPSlot, { index })))
  const props = {
    name: 'pin',
    maxLength: 4,
    defaultValue: '0123',
    disabled: true,
    children: createElement(Fragment, null, group(0), createElement(InputOTPSeparator), group(2)),
  }
  const html = renderToStaticMarkup(createElement(InputOTP, props))
  assert.equal(html.match(/<input\b/gu)?.length, 1)
  assert.match(html, /<input\b(?=[^>]*name="pin")(?=[^>]*disabled="")(?=[^>]*value="0123")/u)
  assert.equal(html.match(/data-slot="input-otp-group"/gu)?.length, 2)
  assert.equal(html.match(/data-slot="input-otp-slot"/gu)?.length, 4)
  assert.match(html, /data-slot="input-otp-separator"/u)
})

test('New York components compose Radix triggers and native links through asChild', async () => {
  const config = JSON.parse(await readFile(new URL('../components.json', import.meta.url), 'utf8'))
  assert.equal(config.style, 'new-york')
  const html = renderToStaticMarkup(
    createElement(Button, { asChild: true }, createElement('a', { href: '/admin' }, '控制台')),
  )
  assert.match(html, /^<a\b/u)
  assert.match(html, /href="\/admin"/u)
  assert.match(html, /\bh-9\b/u)
  assert.doesNotMatch(html, /<button\b/u)
})

test('Checkbox exposes the mixed state and disabled semantics for scope groups', () => {
  const html = renderToStaticMarkup(
    createElement(Checkbox, { checked: 'indeterminate', disabled: true, 'aria-label': '全选' }),
  )
  assert.match(html, /aria-checked="mixed"/u)
  assert.match(html, /data-state="indeterminate"/u)
  assert.match(html, /data-disabled/u)
})

test('AlertDialog uses the composed trigger and keeps a closed confirmation unmounted', () => {
  const html = renderToStaticMarkup(
    createElement(
      AlertDialog,
      { open: false },
      createElement(AlertDialogTrigger, { asChild: true }, createElement(Button, { variant: 'outline' }, '退出登录')),
      createElement(
        AlertDialogContent,
        null,
        createElement(
          AlertDialogHeader,
          null,
          createElement(AlertDialogTitle, null, '确认退出登录'),
          createElement(AlertDialogDescription, null, '退出当前登录会话。'),
        ),
        createElement(
          AlertDialogFooter,
          null,
          createElement(AlertDialogCancel, null, '取消'),
          createElement(AlertDialogAction, null, '确认退出'),
        ),
      ),
    ),
  )
  assert.match(html, /^<button\b/u)
  assert.match(html, /data-slot="alert-dialog-trigger"/u)
  assert.match(html, /aria-haspopup="dialog"/u)
  assert.match(html, /aria-expanded="false"/u)
  assert.doesNotMatch(html, /确认退出登录|role="alertdialog"/u)
})

test('AlertDialogAction preserves the shared Button pending and destructive states', () => {
  const html = renderToStaticMarkup(
    createElement(
      AlertDialog,
      null,
      createElement(
        AlertDialogAction,
        {
          type: 'button',
          variant: 'destructive',
          disabled: true,
          className: 'pending',
        },
        '确认退出',
      ),
    ),
  )
  assert.match(html, /^<button\b/u)
  assert.match(html, /data-slot="alert-dialog-action"/u)
  assert.match(html, /\bdisabled=""/u)
  assert.match(html, /\bbg-destructive\b/u)
  assert.match(html, /\bpending\b/u)
})

test('Avatar renders its fallback and keeps the shared sizing and caller shape', () => {
  const html = renderToStaticMarkup(
    createElement(Avatar, { size: 'sm', className: 'rounded-lg' }, createElement(AvatarFallback, null, 'EV')),
  )
  assert.match(html, /data-slot="avatar"[^>]+data-size="sm"/u)
  assert.match(html, /\brounded-lg\b/u)
  assert.match(html, /data-slot="avatar-fallback"[^>]*>EV<\//u)
})

test('Switch exposes controlled checked and disabled states with its accessible name', () => {
  const checked = renderToStaticMarkup(
    createElement(Switch, {
      checked: true,
      disabled: true,
      size: 'sm',
      'aria-label': '启用账号',
      className: 'enabled-account',
    }),
  )
  assert.match(checked, /role="switch"/u)
  assert.match(checked, /aria-checked="true"/u)
  assert.match(checked, /aria-label="启用账号"/u)
  assert.match(checked, /data-slot="switch"/u)
  assert.match(checked, /data-state="checked"/u)
  assert.match(checked, /data-slot="switch-thumb"/u)
  assert.match(checked, /data-disabled=""/u)
  assert.match(checked, /data-size="sm"/u)
  assert.match(checked, /\benabled-account\b/u)

  const unchecked = renderToStaticMarkup(createElement(Switch, { checked: false, 'aria-label': '启用账号' }))
  assert.match(unchecked, /aria-checked="false"/u)
  assert.doesNotMatch(unchecked, /data-disabled=""/u)
})

test('DropdownMenu uses its rendered trigger and leaves the closed popup unmounted', () => {
  const html = renderToStaticMarkup(
    createElement(
      DropdownMenu,
      null,
      createElement(DropdownMenuTrigger, { asChild: true }, createElement(Button, { variant: 'ghost' }, '用户中心')),
      createElement(
        DropdownMenuContent,
        { side: 'right', align: 'end' },
        createElement(
          DropdownMenuItem,
          { asChild: true },
          createElement('a', { href: '/user-center/login' }, '账号与资料'),
        ),
      ),
    ),
  )
  assert.match(html, /^<button\b/u)
  assert.match(html, /aria-haspopup="menu"/u)
  assert.match(html, /aria-expanded="false"/u)
  assert.match(html, /data-slot="dropdown-menu-trigger"/u)
  assert.doesNotMatch(html, /账号与资料|role="menu"/u)
})

test('Button preserves form semantics and merges caller sizing', () => {
  const html = renderToStaticMarkup(
    createElement(Button, { type: 'submit', disabled: true, className: 'h-11' }, '登录'),
  )
  assert.match(html, /^<button\b/u)
  assert.match(html, /\btype="submit"/u)
  assert.match(html, /\bdisabled=""/u)
  assert.match(html, /\bdata-slot="button"/u)
  assert.match(html, /\bh-11\b/u)
  assert.doesNotMatch(html, /\bh-9\b/u)
})

test('separator dimensions use the orientation attribute emitted by the primitive', () => {
  const html = renderToStaticMarkup(createElement(Separator, { orientation: 'vertical' }))
  assert.match(html, /data-orientation="vertical"/u)
  assert.match(html, /data-\[orientation=vertical\]:w-px/u)
  assert.match(html, /data-\[orientation=horizontal\]:h-px/u)
})

test('Button variants preserve their resting background without Preflight', () => {
  const ghost = renderToStaticMarkup(createElement(Button, { variant: 'ghost' }, '显示密码'))
  assert.match(ghost, /\bbg-transparent\b/u)
  const primary = renderToStaticMarkup(createElement(Button, {}, '登录'))
  assert.match(primary, /\bbg-primary\b/u)
  assert.doesNotMatch(primary, /\bbg-transparent\b/u)
})

test('ButtonLink keeps native link semantics and shared Button variants', () => {
  const html = renderToStaticMarkup(createElement(ButtonLink, { href: '/account', variant: 'link' }, '返回'))
  assert.match(html, /^<a\b/u)
  assert.match(html, /\bhref="\/account"/u)
  assert.match(html, /\bdata-slot="button-link"/u)
  assert.match(html, /\bno-underline\b/u)
  assert.match(html, /underline-offset-4/u)
  assert.doesNotMatch(html, /\brole="button"/u)
})

test('ButtonLink inherits its resting text color when the variant does not set one', () => {
  const ghost = renderToStaticMarkup(createElement(ButtonLink, { href: '/', variant: 'ghost' }, '返回网站首页'))
  assert.match(ghost, /\btext-inherit\b/u)

  const primary = renderToStaticMarkup(createElement(ButtonLink, { href: '/' }, '返回网站首页'))
  assert.match(primary, /\btext-primary-foreground\b/u)
  assert.doesNotMatch(primary, /\btext-inherit\b/u)
})

test('shared fields retain form attributes and expose validation errors', () => {
  const html = renderToStaticMarkup(
    createElement(
      Field,
      { className: 'test-field', ...{ 'data-invalid': 'true' } },
      createElement(FieldLabel, { htmlFor: 'login-email' }, '邮箱'),
      createElement(Input, { id: 'login-email', type: 'email', name: 'email', 'aria-describedby': 'email-error' }),
      createElement(FieldError, {
        id: 'email-error',
        errors: [{ message: '邮箱格式不正确' }, { message: '邮箱格式不正确' }],
      }),
    ),
  )
  assert.match(html, /data-slot="field"/u)
  assert.match(html, /data-invalid="true"/u)
  assert.match(html, /<label[^>]+for="login-email"/u)
  assert.match(html, /<input[^>]+aria-describedby="email-error"/u)
  assert.match(html, /role="alert"[^>]+id="email-error"/u)
  assert.equal([...html.matchAll(/邮箱格式不正确/gu)].length, 1)
  assert.equal(renderToStaticMarkup(createElement(FieldError, {})), '')
  assert.equal(renderToStaticMarkup(createElement(FieldError, { errors: [undefined, { message: '' }] })), '')
})

test('published Tailwind theme scopes site colors and registers shared components', async () => {
  const css = await readFile(new URL(import.meta.resolve('@9z/ui-shared/theme.css')), 'utf8')
  assert.match(css, /\[data-ui-theme=["']site["']\]/u)
  assert.match(css, /@theme inline/u)
  assert.match(css, /@source ["']\.\.\/components["']/u)
  assert.match(css, /--sidebar: oklch\(0\.985 0 0\)/u)
  assert.doesNotMatch(css, /preflight/u)
})

test('the shared Tailwind entry supplies layers and utilities without Preflight', async () => {
  const css = await readFile(new URL(import.meta.resolve('@9z/ui-shared/tailwind.css')), 'utf8')
  assert.match(css, /@layer theme, base, components, utilities/u)
  assert.match(css, /tailwindcss\/utilities\.css" layer\(utilities\) source\(none\)/u)
  assert.match(css, /@import "\.\/theme\.css"/u)
  assert.doesNotMatch(css, /preflight/u)
})

test('shared form composites preserve input and action semantics', () => {
  const html = renderToStaticMarkup(
    createElement(
      FieldGroup,
      null,
      createElement(
        InputGroup,
        null,
        createElement(InputGroupInput, { type: 'password', name: 'password' }),
        createElement(
          InputGroupAddon,
          { align: 'inline-end' },
          createElement(InputGroupButton, { type: 'button', 'aria-label': '显示密码', className: 'toggle' }, '显示'),
        ),
      ),
      createElement(Textarea, { name: 'bio', rows: 3 }),
      createElement(FieldDescription, null, '选填'),
    ),
  )
  assert.match(html, /data-slot="field-group"/u)
  assert.match(html, /<input[^>]+data-slot="input-group-control"[^>]+name="password"/u)
  assert.match(html, /<button[^>]+type="button"[^>]+aria-label="显示密码"/u)
  assert.match(html, /\btoggle\b/u)
  assert.match(html, /<textarea[^>]+name="bio"[^>]+rows="3"/u)
  assert.match(html, /<p[^>]+data-slot="field-description"/u)
})

test('shared feedback uses the shadcn alert slots and role', () => {
  const html = renderToStaticMarkup(
    createElement(
      Alert,
      { variant: 'destructive' },
      createElement(AlertTitle, null, '提交失败'),
      createElement(AlertDescription, null, '请重试'),
    ),
  )
  assert.match(html, /data-slot="alert"/u)
  assert.match(html, /role="alert"/u)
  assert.match(html, /data-slot="alert-title"/u)
  assert.match(html, /data-slot="alert-description"/u)
})

test('only a collapsed shadcn preference closes the desktop sidebar', () => {
  assert.equal(readSidebarOpen(''), true)
  assert.equal(readSidebarOpen('sidebar_state=true'), true)
  assert.equal(readSidebarOpen('sidebar_state=0'), true)
  assert.equal(readSidebarOpen('other_sidebar_state=false'), true)
  assert.equal(readSidebarOpen('other=value; sidebar_state=false; another=value'), false)
})

test('sidebar separates the desktop gap from the fixed navigation panel', () => {
  const html = renderToStaticMarkup(
    createElement(SidebarProvider, { defaultOpen: false }, createElement(Sidebar, { collapsible: 'icon' })),
  )
  assert.match(html, /data-slot="sidebar-wrapper"[^>]+group\/sidebar-wrapper/u)
  assert.match(html, /--sidebar-width:16rem;--sidebar-width-icon:3rem/u)
  assert.match(html, /data-collapsible="icon"/u)
  assert.match(html, /data-slot="sidebar-gap"/u)
  assert.match(html, /data-slot="sidebar-container"[^>]+\bfixed\b/u)
})

test('sidebar navigation uses the sidebar accent for pointer and pressed states', () => {
  for (const html of [
    renderToStaticMarkup(
      createElement(
        SidebarProvider,
        null,
        createElement(SidebarMenuButton, { asChild: true }, createElement('a', { href: '/' }, '编排')),
      ),
    ),
    renderToStaticMarkup(createElement(SidebarMenuSubButton, { href: '/blog' }, '博客')),
  ]) {
    assert.match(html, /<a\b/u)
    assert.match(html, /hover:bg-sidebar-accent\b/u)
    assert.match(html, /active:bg-sidebar-accent\b/u)
    assert.match(html, /focus-visible:ring-2\b/u)
    assert.doesNotMatch(html, /hover:bg-muted\b/u)
  }
})

test('Select renders an accessible trigger, the selected label and the form value', async () => {
  const { Select, SelectTrigger, SelectValue } = await import('@9z/ui-shared/select')
  const select = renderToStaticMarkup(
    createElement(
      Select,
      { name: 'order', defaultValue: 'asc', disabled: true },
      createElement(
        SelectTrigger,
        { 'aria-label': '排序', 'aria-invalid': true },
        createElement(SelectValue, null, '最早'),
      ),
    ),
  )
  assert.match(select, /role="combobox"/u)
  assert.match(select, /aria-label="排序"/u)
  assert.match(select, /aria-invalid="true"/u)
  assert.match(select, /disabled=""/u)
  assert.match(select, /最早/u)
  assert.match(select, /<select[^>]*name="order"/u)
  assert.match(select, /data-state="closed"/u)
  assert.match(select, /lucide-chevron-down/u)
  const custom = renderToStaticMarkup(
    createElement(Select, null, createElement(SelectTrigger, { icon: createElement('svg', { id: 'custom-arrow' }) })),
  )
  assert.match(custom, /<svg[^>]+id="custom-arrow"/u)
  assert.doesNotMatch(custom, /lucide-chevron-down/u)
})

test('popover provides an accessible trigger for article selection', async () => {
  const { Popover, PopoverTrigger } = await import('@9z/ui-shared/popover')
  const html = renderToStaticMarkup(createElement(Popover, null, createElement(PopoverTrigger, null, '选择文章')))
  assert.match(html, /aria-haspopup="dialog"/u)
  assert.match(html, /aria-expanded="false"/u)
})

test('public search and reading components keep accessible semantics', async () => {
  const { Dialog, DialogTrigger } = await import('@9z/ui-shared/dialog')
  const { Spinner } = await import('@9z/ui-shared/spinner')
  const { Badge } = await import('@9z/ui-shared/badge')
  const { Tabs, TabsList, TabsTrigger } = await import('@9z/ui-shared/tabs')
  assert.match(
    renderToStaticMarkup(createElement(Dialog, null, createElement(DialogTrigger, null, '搜索'))),
    /aria-haspopup="dialog"/u,
  )
  assert.match(renderToStaticMarkup(createElement(Spinner, { 'aria-label': '加载中' })), /role="status"/u)
  const busy = renderToStaticMarkup(
    createElement(Spinner, { icon: props => createElement('svg', { ...props, id: 'custom-spinner' }) }),
  )
  assert.match(busy, /id="custom-spinner"/u)
  assert.match(busy, /role="status"/u)
  assert.match(busy, /animate-spin/u)
  assert.match(renderToStaticMarkup(createElement(Badge, null, '草稿')), /data-slot="badge"/u)
  assert.match(
    renderToStaticMarkup(
      createElement(
        Tabs,
        { defaultValue: 'read' },
        createElement(TabsList, null, createElement(TabsTrigger, { value: 'read' }, '目录')),
      ),
    ),
    /role="tab"/u,
  )
  assert.match(
    await readFile(new URL('../dist/styles/theme.css', import.meta.url), 'utf8'),
    /\[data-ui-theme="site"\]\.dark/u,
  )
})
test('CheckboxGroups exposes a mixed state at both levels and labels each item', async () => {
  const { CheckboxGroups } = await import('@9z/ui-shared/checkbox-groups')
  const html = renderToStaticMarkup(
    createElement(CheckboxGroups, {
      groups: [
        {
          id: 'blog',
          label: '博客',
          items: [
            { id: 'read', label: '查看' },
            { id: 'edit', label: '编辑', description: '修改草稿' },
          ],
        },
      ],
      value: ['read'],
      onChange: () => {},
    }),
  )
  assert.equal(html.match(/aria-checked="mixed"/g)?.length, 2)
  assert.match(html, /修改草稿/)
  assert.match(html, /博客/)
  assert.match(html, /aria-expanded="true"/)
})

test('the shared site intro only lays out the supplied title and content', async () => {
  const { SiteIntro } = await import('@9z/ui-shared/site-intro')
  const html = renderToStaticMarkup(createElement(SiteIntro, { title: '标题。' }, '介绍'))
  assert.match(html, /<h2\b[^>]*>标题<span[^>]*>。<\/span><\/h2>/u)
  assert.match(html, /介绍/u)
  assert.doesNotMatch(html, /<(?:pre|img)\b|grid-cols/u)
})

test('the shared header keeps the supplied link order and a separate account slot', async () => {
  const { SiteHeader, SiteBrand } = await import('@9z/ui-shared/site-header')
  const links = [
    { key: 'first', title: '作品', href: '/lab/projects' },
    { key: 'second', title: '文章', href: '/notes/list' },
  ]
  const html = renderToStaticMarkup(
    createElement(
      SiteHeader,
      { links, newTab: true, account: '当前账号' },
      createElement(SiteBrand, { title: '我的.站点' }),
    ),
  )
  assert.match(html, /lucide-gallery-vertical-end/u)
  assert.match(html, /我的<span[^>]*>\.<\/span>站点/u)
  assert.match(html, /<nav\b.*首页.*作品.*文章.*<\/nav>.*当前账号/u)
  assert.deepEqual(
    [...html.matchAll(/<a\b[^>]*href="([^"]+)"/gu)].map(match => match[1]),
    ['/', ...links.map(l => l.href)],
  )
  assert.equal(html.match(/aria-current="page"/gu)?.length, 1)
  assert.equal(html.match(/target="_blank"/gu)?.length, 3)
})

test('column grids and editing controls are available through the shared UI exports', async () => {
  const { ItemGroup, Item } = await import('@9z/ui-shared/item')
  const { ResizablePanelGroup, ResizablePanel, ResizableHandle } = await import('@9z/ui-shared/resizable')
  const { ResponsiveColumns, columnsFit } = await import('@9z/ui-shared/responsive-columns')
  const { Tooltip, TooltipProvider, TooltipTrigger } = await import('@9z/ui-shared/tooltip')
  const controls = renderToStaticMarkup(
    createElement(
      Fragment,
      null,
      createElement(ItemGroup, null, createElement('li', null, createElement(Item, null, '内容'))),
      createElement(TooltipProvider, null, createElement(Tooltip, null, createElement(TooltipTrigger, null, '提示'))),
      createElement(
        ResizablePanelGroup,
        { orientation: 'horizontal' },
        createElement(ResizablePanel, { id: 'left' }, '左'),
        createElement(ResizableHandle, { withHandle: true, 'aria-label': '列宽' }),
        createElement(ResizablePanel, { id: 'right' }, '右'),
      ),
    ),
  )
  for (const slot of ['item-group', 'item', 'tooltip-trigger', 'resizable-panel-group', 'resizable-handle']) {
    assert.ok(controls.includes(`data-slot="${slot}"`), slot)
  }
  const grid = renderToStaticMarkup(createElement(ResponsiveColumns, { widths: [60, 40] }, '左', '右'))
  assert.match(grid, /--tracks:minmax\(0, 60fr\) minmax\(0, 40fr\)/u)
  const divided = renderToStaticMarkup(
    createElement(ResponsiveColumns, { widths: [60, 40], divided: true }, '左', '右'),
  )
  assert.equal(divided.match(/data-orientation="vertical"/gu)?.length, 1)
  for (const count of [2, 3, 4]) {
    assert.equal(columnsFit(375, count), false)
    assert.equal(columnsFit(800, count), true)
  }
})

test('radio group exports the selected item and supports visual choices', async () => {
  const { RadioGroup, RadioGroupItem } = await import('@9z/ui-shared/radio-group')
  const html = renderToStaticMarkup(
    createElement(RadioGroup, { defaultValue: 'a' }, createElement(RadioGroupItem, { value: 'a' }, '示例')),
  )
  assert.match(html, /role="radiogroup"/u)
  assert.match(html, /aria-checked="true"/u)
  assert.match(html, /示例/u)
})
