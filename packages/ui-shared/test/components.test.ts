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
import { ButtonLink } from '@9z/ui-shared/button-link'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@9z/ui-shared/dropdown-menu'
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from '@9z/ui-shared/field'
import { Input } from '@9z/ui-shared/input'
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from '@9z/ui-shared/input-group'
import { Separator } from '@9z/ui-shared/separator'
import { Sidebar, SidebarMenuButton, SidebarMenuSubButton, SidebarProvider } from '@9z/ui-shared/sidebar'
import { Switch } from '@9z/ui-shared/switch'
import { Textarea } from '@9z/ui-shared/textarea'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

test('AlertDialog uses the composed trigger and keeps a closed confirmation unmounted', () => {
  const html = renderToStaticMarkup(
    createElement(
      AlertDialog,
      { open: false },
      createElement(AlertDialogTrigger, { render: createElement(Button, { variant: 'outline' }) }, '退出登录'),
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
      AlertDialogAction,
      {
        type: 'button',
        variant: 'destructive',
        disabled: true,
        className: state => (state.disabled ? 'pending' : undefined),
      },
      '确认退出',
    ),
  )
  assert.match(html, /^<button\b/u)
  assert.match(html, /data-slot="alert-dialog-action"/u)
  assert.match(html, /\bdisabled=""/u)
  assert.match(html, /\btext-destructive\b/u)
  assert.match(html, /\bpending\b/u)
})

test('Avatar renders its fallback and keeps the shared sizing and caller shape', () => {
  const html = renderToStaticMarkup(
    createElement(Avatar, { size: 'sm', className: () => 'rounded-lg' }, createElement(AvatarFallback, null, 'EV')),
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
      className: state => (state.checked ? 'enabled-account' : undefined),
    }),
  )
  assert.match(checked, /role="switch"/u)
  assert.match(checked, /aria-checked="true"/u)
  assert.match(checked, /aria-label="启用账号"/u)
  assert.match(checked, /data-slot="switch"/u)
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
      createElement(DropdownMenuTrigger, { render: createElement(Button, { variant: 'ghost' }) }, '用户中心'),
      createElement(
        DropdownMenuContent,
        { side: 'right', align: 'end' },
        createElement(DropdownMenuItem, { render: createElement('a', { href: '/user-center/login' }) }, '账号与资料'),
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
  assert.doesNotMatch(html, /\bh-8\b/u)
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
  assert.match(css, /--background: #fafaf9/u)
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
          createElement(
            InputGroupButton,
            { type: 'button', 'aria-label': '显示密码', className: () => 'toggle' },
            '显示',
          ),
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
    renderToStaticMarkup(createElement(SidebarMenuButton, { render: createElement('a', { href: '/' }) }, '总览')),
    renderToStaticMarkup(createElement(SidebarMenuSubButton, { href: '/blog' }, '博客')),
  ]) {
    assert.match(html, /^<a\b/u)
    assert.match(html, /hover:bg-sidebar-accent\b/u)
    assert.match(html, /active:bg-sidebar-accent\b/u)
    assert.match(html, /focus-visible:ring-2\b/u)
    assert.doesNotMatch(html, /hover:bg-muted\b/u)
  }
})
