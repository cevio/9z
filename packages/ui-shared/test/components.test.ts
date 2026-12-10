import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { Alert, AlertDescription, AlertTitle } from '@9z/ui-shared/alert'
import { Button } from '@9z/ui-shared/button'
import { ButtonLink } from '@9z/ui-shared/button-link'
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from '@9z/ui-shared/field'
import { Input } from '@9z/ui-shared/input'
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from '@9z/ui-shared/input-group'
import { Textarea } from '@9z/ui-shared/textarea'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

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
          createElement(InputGroupButton, { type: 'button', 'aria-label': '显示密码' }, '显示'),
        ),
      ),
      createElement(Textarea, { name: 'bio', rows: 3 }),
      createElement(FieldDescription, null, '选填'),
    ),
  )
  assert.match(html, /data-slot="field-group"/u)
  assert.match(html, /<input[^>]+data-slot="input-group-control"[^>]+name="password"/u)
  assert.match(html, /<button[^>]+type="button"[^>]+aria-label="显示密码"/u)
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
