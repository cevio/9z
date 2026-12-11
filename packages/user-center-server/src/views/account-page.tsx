'use client'

import { isLoginExpired } from '@9z/auth-center-shared/failure'
import { AuthorizationScene, authStartLocation, loginChallengePattern } from '@9z/auth-center-shared/scene'
import { Alert, AlertDescription } from '@9z/ui-shared/alert'
import { Button } from '@9z/ui-shared/button'
import { ButtonLink } from '@9z/ui-shared/button-link'
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from '@9z/ui-shared/field'
import { Input } from '@9z/ui-shared/input'
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from '@9z/ui-shared/input-group'
import { Textarea } from '@9z/ui-shared/textarea'
import {
  type UserCenterPage,
  userAccountForbiddenCode,
  userCenterApiPath,
  userCenterLoginForbiddenPath,
  userCenterPagePath,
} from '@9z/user-center-shared'
import Eye from 'lucide-react/icons/eye'
import EyeOff from 'lucide-react/icons/eye-off'
import type { ComponentProps, FormEvent, ReactNode } from 'react'
import { useCallback, useEffect, useRef, useState } from 'react'
import type { AccountPageView, EditableProfile } from '../http/account-page.js'
import {
  normalizeAccountEmail,
  verificationCodeLength,
  verificationCodeMessage,
  verificationCodePattern,
} from '../protocol/account-rules.js'
import './account-utilities.css'
import './account.css'

type AccountPayload = Record<string, string>
type RequestAction = 'check' | 'send' | 'save'
type AuthorizationResponse = { loginRequired?: boolean; loginChallenge?: string; redirectTo?: string }
type AccountSuccess = AuthorizationResponse & { ok: true; profileRequired?: boolean; profileTag?: string }
type AccountError = { message: string; field?: string; status?: number }
type AccountResponse = AuthorizationResponse & {
  ok?: boolean
  profileRequired?: boolean
  error?: string
  field?: string
  code?: string
}
type RequestOptions = {
  isCurrent?: () => boolean
  profileTag?: string
  onError?: (status: number, code?: string) => void
  onRetryAfter?: (seconds: number) => void
}
type AccountViewProps = { returnTo: string; profile?: EditableProfile }

const loginPath = userCenterPagePath('login')
const registerPath = userCenterPagePath('register')
const profilePath = userCenterPagePath('profile')
const forgotPath = userCenterPagePath('forgot-password')
const requestError = '暂时无法完成操作，请稍后重试。'

function accountLink(path: string, returnTo: string, loginChallenge?: string) {
  const params = new URLSearchParams()
  if (returnTo && returnTo !== '/') params.set('returnTo', returnTo)
  if (loginChallenge) params.set('loginChallenge', loginChallenge)
  const query = params.toString()
  return query ? `${path}?${query}` : path
}

function openProfile(returnTo: string, profileTag?: string, loginChallenge?: string) {
  const path = accountLink(profilePath, returnTo, loginChallenge)
  window.location.assign(profileTag ? `${path}#${profileTag}` : path)
}

function formInput(form: HTMLFormElement, name: string) {
  const field = form.elements.namedItem(name)
  return field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement ? field : null
}

function formValues(form: HTMLFormElement) {
  const values = new FormData(form)
  return (name: string) => String(values.get(name) ?? '')
}

function inputError(input: HTMLInputElement | HTMLTextAreaElement) {
  const value = input.name === 'password' || input.name === 'confirmation' ? input.value : input.value.trim()
  if (input.required && !value) {
    return `请填写${input.labels?.[0]?.textContent?.trim()}。`
  }
  if (input.validity.typeMismatch) {
    return input.type === 'email' ? '请输入有效的邮箱地址。' : '请输入有效的网址。'
  }
  if (input.validity.patternMismatch) return verificationCodeMessage
  return ''
}

function useAccountRequest(route: UserCenterPage) {
  const busy = useRef(false)
  const [ready, setReady] = useState(false)
  const [pending, setPending] = useState<RequestAction | null>(null)
  const [error, setError] = useState<AccountError | null>(null)

  useEffect(() => {
    setReady(true)
  }, [])

  const reject = useCallback((form: HTMLFormElement, message: string, field?: string, status?: number) => {
    const input = field ? formInput(form, field) : null
    setError({ message, field: input?.name, status })
    input?.focus()
  }, [])

  function check(form: HTMLFormElement, name?: string) {
    for (const input of form.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('input, textarea')) {
      if (name && input.name !== name) continue
      const message = inputError(input)
      if (message) {
        reject(form, message, input.name)
        return false
      }
    }
    return true
  }

  const run = useCallback(
    async (
      form: HTMLFormElement,
      action: RequestAction,
      payload: AccountPayload | { scene: AuthorizationScene.Web; params: { returnTo: string } },
      options: RequestOptions = {},
    ): Promise<AccountSuccess | undefined> => {
      if (busy.current) return
      busy.current = true
      setPending(action)
      setError(null)
      try {
        const response = await fetch(userCenterApiPath(route), {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            ...(options.profileTag && { 'if-match': `"${options.profileTag}"` }),
          },
          body: JSON.stringify(payload),
        })
        const body = (await response.json().catch(() => null)) as AccountResponse | null
        if (options.isCurrent?.() === false) return
        if (options.onRetryAfter) {
          const retryAfter = Number(response.headers.get('retry-after'))
          if (Number.isSafeInteger(retryAfter) && retryAfter > 0) options.onRetryAfter(retryAfter)
        }
        if (response.ok && body?.ok === true) {
          return {
            ok: true,
            profileRequired: body.profileRequired === true,
            profileTag: response.headers.get('etag')?.match(/^"([0-9a-f]{64})"$/)?.[1],
            loginRequired: body.loginRequired === true,
            loginChallenge: typeof body.loginChallenge === 'string' ? body.loginChallenge : undefined,
            redirectTo: typeof body.redirectTo === 'string' ? body.redirectTo : undefined,
          }
        }
        reject(
          form,
          typeof body?.error === 'string' && body.error ? body.error : requestError,
          typeof body?.field === 'string' ? body.field : undefined,
          response.status,
        )
        options.onError?.(response.status, body?.code)
      } catch {
        if (options.isCurrent?.() !== false) reject(form, requestError)
      } finally {
        busy.current = false
        setPending(null)
      }
    },
    [reject, route],
  )

  return {
    ready,
    pending,
    errorStatus: error?.status,
    formError: error && !error.field ? error.message : undefined,
    fieldError: (name: string) => (error?.field === name ? error.message : undefined),
    clearError: () => setError(null),
    reject,
    check,
    run,
  }
}

function useResendCooldown() {
  const [retryWindow, setRetryWindow] = useState<{ email: string; deadline: number } | null>(null)
  const [seconds, setSeconds] = useState(0)

  useEffect(() => {
    if (!retryWindow) return
    const interval = window.setInterval(() => {
      const remaining = Math.max(0, Math.ceil((retryWindow.deadline - Date.now()) / 1000))
      setSeconds(remaining)
      if (!remaining) window.clearInterval(interval)
    }, 250)
    return () => window.clearInterval(interval)
  }, [retryWindow])

  return {
    seconds,
    start(email: string, seconds: number) {
      setRetryWindow({ email, deadline: Date.now() + seconds * 1000 })
      setSeconds(seconds)
    },
    clear(unlessEmail?: string) {
      if (!retryWindow || retryWindow.email === unlessEmail) return
      setRetryWindow(null)
      setSeconds(0)
    },
  }
}

const controlLayout = 'h-[46px] bg-surface px-[13px] md:text-base'
const actionLayout = 'mt-[3px] h-[46px] w-full'
const linkLayout = 'h-auto p-0'

type FieldProps = {
  id: string
  label: string
  optional?: boolean
  action?: ReactNode
  error?: string
  note?: string
}

type InputProps = FieldProps &
  Omit<ComponentProps<'input'>, 'id' | 'name'> & {
    name: string
    reveal?: boolean
  }

function PageTitle(props: ComponentProps<'h1'>) {
  return (
    <h1
      id="account-title"
      className="m-0 mb-[34px] text-center text-[34px] leading-[1.22] font-[670] tracking-[-0.047em] max-[560px]:mb-[30px] max-[560px]:text-[31px]"
      {...props}
    />
  )
}

function AccountField({ id, label, optional, action, error, note, children }: FieldProps & { children: ReactNode }) {
  return (
    <Field className="gap-[7px]" data-invalid={error ? true : undefined}>
      <div className="flex items-baseline justify-between gap-3">
        <FieldLabel className="text-[13px]" htmlFor={id}>
          {label}
          {optional && <span className="font-normal text-muted-foreground">选填</span>}
        </FieldLabel>
        {action}
      </div>
      {children}
      <FieldError id={`${id}-error`}>{error}</FieldError>
      {note && (
        <FieldDescription id={`${id}-note`} role="status">
          {note}
        </FieldDescription>
      )}
    </Field>
  )
}

function usePasswordVisibility(password: boolean) {
  const [visible, setVisible] = useState(false)
  const input = useRef<HTMLInputElement>(null)

  useEffect(() => {
    const field = input.current
    if (!password || !field) return

    const clearPassword = (event: PageTransitionEvent) => {
      if (!event.persisted) return
      field.value = ''
      field.type = 'password'
      setVisible(false)
    }

    window.addEventListener('pagehide', clearPassword)
    window.addEventListener('pageshow', clearPassword)
    return () => {
      window.removeEventListener('pagehide', clearPassword)
      window.removeEventListener('pageshow', clearPassword)
    }
  }, [password])

  return { input, visible, toggle: () => setVisible(value => !value) }
}

function InputField({ id, name, label, optional, action, error, note, reveal, type, ref, ...inputProps }: InputProps) {
  const password = type === 'password'
  const { input, visible, toggle } = usePasswordVisibility(password)
  const description = [error && `${id}-error`, note && `${id}-note`].filter(Boolean).join(' ')
  const control = {
    ...inputProps,
    id,
    name,
    type: password && visible ? 'text' : type,
    ref: password ? input : ref,
    'aria-describedby': description || undefined,
    'aria-invalid': error ? true : undefined,
  }
  const VisibilityIcon = visible ? EyeOff : Eye

  return (
    <AccountField id={id} label={label} optional={optional} action={action} error={error} note={note}>
      {reveal ? (
        <InputGroup className="h-[46px] bg-surface">
          <InputGroupInput {...control} className="ps-[13px] md:text-base" />
          <InputGroupAddon align="inline-end">
            <InputGroupButton
              type="button"
              size="icon-sm"
              aria-label={`显示${label}`}
              aria-controls={id}
              aria-pressed={visible}
              onClick={toggle}
            >
              <VisibilityIcon data-icon="inline-start" aria-hidden="true" />
            </InputGroupButton>
          </InputGroupAddon>
        </InputGroup>
      ) : (
        <Input {...control} className={controlLayout} />
      )}
    </AccountField>
  )
}

type EmailProps = Omit<InputProps, 'name' | 'type' | 'label'> & { label?: string }

function EmailField({ label = '邮箱', ...props }: EmailProps) {
  return (
    <InputField
      type="email"
      name="email"
      label={label}
      placeholder="name@example.com"
      autoComplete="email"
      inputMode="email"
      autoCapitalize="none"
      spellCheck={false}
      required
      {...props}
    />
  )
}

function CodeField(props: Pick<InputProps, 'id' | 'action' | 'error' | 'note' | 'readOnly' | 'ref'>) {
  return (
    <InputField
      name="code"
      label="邮箱验证码"
      inputMode="numeric"
      pattern={verificationCodePattern}
      maxLength={verificationCodeLength}
      autoComplete="one-time-code"
      placeholder={`输入 ${verificationCodeLength} 位验证码`}
      required
      {...props}
    />
  )
}

function CodeButton({
  initialLabel,
  seconds,
  pending,
  ready,
  onClick,
}: {
  initialLabel: string
  seconds: number
  pending: RequestAction | null
  ready: boolean
  onClick: () => void
}) {
  return (
    <Button
      variant="link"
      size="xs"
      className={linkLayout}
      type="button"
      disabled={!ready || pending !== null || seconds > 0}
      onClick={onClick}
    >
      {pending === 'send' ? '发送中…' : seconds > 0 ? `${seconds} 秒后重发` : initialLabel}
    </Button>
  )
}

function FormError({ message }: { message?: string }) {
  return message ? (
    <Alert variant="destructive">
      <AlertDescription>{message}</AlertDescription>
    </Alert>
  ) : null
}

function ReturnLink({ returnTo, register = false }: AccountViewProps & { register?: boolean }) {
  return (
    <p className="m-0 mt-[25px] flex justify-center gap-1 text-[13px] text-muted-foreground">
      {register && <span>已有账号？</span>}
      <ButtonLink
        variant="link"
        size="xs"
        className={linkLayout}
        href={authStartLocation(AuthorizationScene.Web, returnTo)}
      >
        返回登录
      </ButtonLink>
    </p>
  )
}

function Completion({
  title,
  description,
  link,
  returnTo,
}: AccountViewProps & { title: string; description: string; link: string }) {
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => heading.current?.focus(), [])
  return (
    <>
      <PageTitle ref={heading} tabIndex={-1}>
        {title}
      </PageTitle>
      <p className="m-0 -mt-3 mb-6 text-center text-muted-foreground">{description}</p>
      <ButtonLink size="lg" className={actionLayout} href={authStartLocation(AuthorizationScene.Web, returnTo)}>
        {link}
      </ButtonLink>
    </>
  )
}

function Login({ returnTo }: AccountViewProps) {
  const form = useRef<HTMLFormElement>(null)
  const request = useAccountRequest('login')
  const { reject, run } = request
  const [flow, setFlow] = useState<'checking' | 'retry' | 'expired' | { loginChallenge: string }>('checking')
  const [passwordVersion, setPasswordVersion] = useState(0)

  const start = useCallback(async () => {
    const current = form.current
    if (!current) return
    setFlow('checking')
    const result = await run(
      current,
      'check',
      { scene: AuthorizationScene.Web, params: { returnTo: returnTo || '/' } },
      {
        isCurrent: () => current.isConnected,
      },
    )
    if (result?.redirectTo) {
      window.location.replace(result.redirectTo)
      return
    }
    if (result?.loginRequired && result.loginChallenge) {
      setFlow({ loginChallenge: result.loginChallenge })
      return
    }
    if (result) reject(current, requestError)
    setFlow('retry')
  }, [reject, returnTo, run])

  useEffect(() => {
    const loginChallenge = new URLSearchParams(window.location.search).get('loginChallenge')
    if (loginChallenge && loginChallengePattern.test(loginChallenge)) {
      setFlow({ loginChallenge })
      return
    }
    void start()
  }, [start])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (request.pending || flow === 'checking') return
    if (flow === 'expired') {
      window.location.replace(authStartLocation(AuthorizationScene.Web, returnTo))
      return
    }
    if (flow === 'retry') {
      if (request.errorStatus === 400) window.location.replace(loginPath)
      else void start()
      return
    }
    const currentForm = event.currentTarget
    if (!request.check(currentForm)) return
    const value = formValues(currentForm)
    const email = normalizeAccountEmail(value('email'))
    const password = value('password')
    const result = await run(
      currentForm,
      'save',
      { email, password, loginChallenge: flow.loginChallenge },
      {
        isCurrent() {
          const current = formValues(currentForm)
          return (
            currentForm.isConnected &&
            normalizeAccountEmail(current('email')) === email &&
            current('password') === password
          )
        },
        onError(status, code) {
          if (status === 403 && code === userAccountForbiddenCode) {
            window.location.replace(userCenterLoginForbiddenPath)
          } else if (isLoginExpired(status, code)) setFlow('expired')
        },
      },
    )
    if (!result) return
    setPasswordVersion(version => version + 1)
    if (result.profileRequired && result.loginChallenge) {
      openProfile(returnTo, result.profileTag, result.loginChallenge)
    } else if (result.redirectTo) {
      window.location.replace(result.redirectTo)
    } else {
      reject(currentForm, requestError)
    }
  }

  const checking = flow === 'checking' || request.pending === 'check'
  const submitting = request.pending === 'save'
  const busy = checking || submitting
  const retrying = flow === 'retry' || flow === 'expired'

  return (
    <>
      <PageTitle>登录账号</PageTitle>
      <form ref={form} method="post" noValidate aria-busy={busy} onChange={request.clearError} onSubmit={submit}>
        <FieldGroup className="gap-[18px]">
          <EmailField
            id="login-email"
            autoComplete="username"
            readOnly={submitting}
            error={request.fieldError('email')}
          />
          <InputField
            key={passwordVersion}
            id="login-password"
            name="password"
            label="密码"
            type="password"
            placeholder="输入密码"
            autoComplete="current-password"
            readOnly={submitting}
            error={request.fieldError('password')}
            action={
              <ButtonLink variant="link" size="xs" className={linkLayout} href={accountLink(forgotPath, returnTo)}>
                忘记密码？
              </ButtonLink>
            }
            reveal
            required
          />
          <FormError message={request.formError} />
          <Button className={actionLayout} size="lg" type="submit" disabled={busy}>
            {checking ? '检查登录状态…' : submitting ? '验证中…' : retrying ? '重试' : '登录'}
          </Button>
        </FieldGroup>
      </form>
      <p className="m-0 mt-[25px] flex justify-center gap-1 text-[13px] text-muted-foreground">
        <span>还没有账号？</span>
        <ButtonLink variant="link" size="xs" className={linkLayout} href={accountLink(registerPath, returnTo)}>
          注册账号
        </ButtonLink>
      </p>
    </>
  )
}

function Register({ returnTo }: AccountViewProps) {
  const form = useRef<HTMLFormElement>(null)
  const code = useRef<HTMLInputElement>(null)
  const request = useAccountRequest('register')
  const cooldown = useResendCooldown()
  const [sentTo, setSentTo] = useState('')
  const saving = request.pending === 'save'

  async function send() {
    const currentForm = form.current
    if (!currentForm || !request.check(currentForm, 'email')) return
    const email = normalizeAccountEmail(formValues(currentForm)('email'))
    if (
      !(await request.run(currentForm, 'send', { email }, { onRetryAfter: seconds => cooldown.start(email, seconds) }))
    ) {
      return
    }
    setSentTo(email)
    code.current?.focus()
  }

  function changeEmail(value: string) {
    const email = normalizeAccountEmail(value)
    cooldown.clear(email)
    if (sentTo && email !== sentTo) {
      setSentTo('')
      if (code.current) code.current.value = ''
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const currentForm = event.currentTarget
    if (!request.check(currentForm)) return
    const value = formValues(currentForm)
    const email = normalizeAccountEmail(value('email'))
    const result = await request.run(currentForm, 'save', { email, password: value('password'), code: value('code') })
    if (result) openProfile(returnTo, result.profileTag)
  }

  return (
    <>
      <PageTitle>注册账号</PageTitle>
      <form
        ref={form}
        method="post"
        data-long-form=""
        noValidate
        aria-busy={request.pending !== null}
        onChange={request.clearError}
        onSubmit={submit}
      >
        <FieldGroup className="gap-[18px]">
          <EmailField
            id="register-email"
            error={request.fieldError('email')}
            readOnly={request.pending !== null}
            onChange={event => changeEmail(event.currentTarget.value)}
          />
          <InputField
            id="register-password"
            name="password"
            label="密码"
            type="password"
            placeholder="设置密码"
            autoComplete="new-password"
            error={request.fieldError('password')}
            readOnly={saving}
            reveal
            required
          />
          <CodeField
            ref={code}
            id="register-code"
            error={request.fieldError('code')}
            readOnly={saving}
            note={sentTo ? '验证码已发送，请查收邮件。' : undefined}
            action={
              <CodeButton
                initialLabel={sentTo ? '重新发送' : '发送验证码'}
                pending={request.pending}
                ready={request.ready}
                seconds={cooldown.seconds}
                onClick={send}
              />
            }
          />
          <FormError message={request.formError} />
          <Button
            className={actionLayout}
            size="lg"
            type="submit"
            disabled={!request.ready || request.pending !== null}
          >
            {saving ? '注册中…' : '注册并继续'}
          </Button>
        </FieldGroup>
      </form>
      <ReturnLink returnTo={returnTo} register />
    </>
  )
}

function Profile({ returnTo, profile }: AccountViewProps) {
  const request = useAccountRequest('profile')
  const [profileTag, setProfileTag] = useState<string | null>()
  const [saved, setSaved] = useState(false)
  const initialProfile = profileTag ? undefined : profile
  const editing = initialProfile !== undefined
  const saving = request.pending === 'save'

  useEffect(() => {
    // URL fragments never reach the server, and a grant can coexist with a Web session.
    function selectProfileMode() {
      const tag = window.location.hash.match(/^#([0-9a-f]{64})$/u)?.[1] ?? null
      setProfileTag(tag)
      if (!tag && !profile) window.location.replace(authStartLocation(AuthorizationScene.Web, profilePath))
    }
    selectProfileMode()
    window.addEventListener('hashchange', selectProfileMode)
    return () => window.removeEventListener('hashchange', selectProfileMode)
  }, [profile])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    if ((!editing && !profileTag) || !request.check(form)) return
    setSaved(false)
    const value = formValues(form)
    const changes: AccountPayload = { nick_name: value('nick_name').trim() }
    for (const name of ['avatar_url', 'bio', 'website_url']) {
      const text = value(name).trim()
      if (editing || text) changes[name] = text
    }
    if (profileTag) {
      const loginChallenge = new URLSearchParams(window.location.search).get('loginChallenge')
      if (loginChallenge) changes.loginChallenge = loginChallenge
    }
    if (initialProfile) changes.expectedUserId = initialProfile.userId
    const result = await request.run(form, 'save', changes, { profileTag: profileTag ?? undefined })
    if (result?.redirectTo) window.location.replace(result.redirectTo)
    else if (result) setSaved(true)
  }

  if (saved && !editing) {
    return <Completion title="资料已保存" description="可以使用邮箱和密码登录。" link="前往登录" returnTo={returnTo} />
  }

  const bioError = request.fieldError('bio')
  return (
    <>
      <PageTitle>{editing ? '修改个人信息' : '完善资料'}</PageTitle>
      <form
        key={editing ? 'edit' : 'complete'}
        method="post"
        data-long-form=""
        noValidate
        aria-busy={request.pending !== null}
        onChange={() => {
          setSaved(false)
          request.clearError()
        }}
        onSubmit={submit}
      >
        <FieldGroup className="gap-[18px]">
          <InputField
            id="nickname"
            name="nick_name"
            label="昵称"
            autoComplete="nickname"
            placeholder="输入昵称"
            defaultValue={initialProfile?.nick_name ?? undefined}
            error={request.fieldError('nick_name')}
            readOnly={saving}
            required
          />
          <InputField
            id="avatar"
            name="avatar_url"
            label="头像地址"
            type="url"
            placeholder="https://"
            defaultValue={initialProfile?.avatar_url ?? undefined}
            error={request.fieldError('avatar_url')}
            readOnly={saving}
            optional
          />
          <AccountField id="bio" label="简介" error={bioError} optional>
            <Textarea
              id="bio"
              name="bio"
              rows={2}
              className="min-h-[82px] bg-surface md:text-base"
              placeholder="简单介绍自己"
              defaultValue={initialProfile?.bio ?? undefined}
              readOnly={saving}
              aria-invalid={bioError ? true : undefined}
              aria-describedby={bioError ? 'bio-error' : undefined}
            />
          </AccountField>
          <InputField
            id="website"
            name="website_url"
            label="个人网站地址"
            type="url"
            autoComplete="url"
            placeholder="https://"
            defaultValue={initialProfile?.website_url ?? undefined}
            error={request.fieldError('website_url')}
            readOnly={saving}
            optional
          />
          <FormError message={request.formError} />
          {saved && (
            <Alert role="status">
              <AlertDescription>资料已保存</AlertDescription>
            </Alert>
          )}
          <Button
            className={actionLayout}
            size="lg"
            type="submit"
            disabled={!request.ready || profileTag === undefined || (!editing && !profileTag) || saving}
          >
            {saving ? '保存中…' : '保存资料'}
          </Button>
        </FieldGroup>
      </form>
      {editing && request.errorStatus === 409 ? (
        <ButtonLink variant="link" size="xs" className="mt-[25px] w-full" href={profilePath}>
          重新加载资料
        </ButtonLink>
      ) : (
        (request.errorStatus === 401 || request.errorStatus === 409) && (
          <ReturnLink returnTo={editing ? profilePath : returnTo} />
        )
      )}
    </>
  )
}

function ForgotPassword({ returnTo }: AccountViewProps) {
  const request = useAccountRequest('forgot-password')
  const cooldown = useResendCooldown()
  const emailInput = useRef<HTMLInputElement>(null)
  const codeInput = useRef<HTMLInputElement>(null)
  const resetForm = useRef<HTMLFormElement>(null)
  const [email, setEmail] = useState('')
  const [attemptedAddress, setAttemptedAddress] = useState('')
  const [step, setStep] = useState<'send' | 'reset' | 'done'>('send')
  const { errorStatus } = request
  const saving = request.pending === 'save'
  const canEnterCode =
    attemptedAddress && request.formError && (errorStatus === undefined || errorStatus === 429 || errorStatus >= 500)

  useEffect(() => {
    if (step === 'reset') codeInput.current?.focus()
    if (step === 'send' && email) emailInput.current?.focus()
  }, [step, email])

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    if (!request.check(form)) return
    const address = normalizeAccountEmail(formValues(form)('email'))
    setAttemptedAddress(address)
    if (cooldown.seconds > 0) return
    if (
      !(await request.run(
        form,
        'send',
        { email: address },
        { onRetryAfter: seconds => cooldown.start(address, seconds) },
      ))
    ) {
      return
    }
    showReset(address)
  }

  function showReset(address: string) {
    setEmail(address)
    setStep('reset')
  }

  function enterReceivedCode() {
    const input = emailInput.current
    const form = input?.form
    if (!input || !form || !request.check(form)) return
    if (normalizeAccountEmail(input.value) !== attemptedAddress) {
      request.reject(form, '邮箱已更改，请重新发送验证码。', 'email')
      return
    }
    request.clearError()
    showReset(attemptedAddress)
  }

  async function resend() {
    if (
      resetForm.current &&
      (await request.run(
        resetForm.current,
        'send',
        { email },
        { onRetryAfter: seconds => cooldown.start(email, seconds) },
      ))
    ) {
      codeInput.current?.focus()
    }
  }

  function changeAddress() {
    request.clearError()
    cooldown.clear()
    setStep('send')
  }

  async function reset(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    if (!request.check(form)) return
    const value = formValues(form)
    const password = value('password')
    const confirmation = value('confirmation')
    if (password !== confirmation) {
      request.reject(form, '两次输入的新密码需要一致。', 'confirmation')
      return
    }
    if (await request.run(form, 'save', { email, code: value('code'), password, confirmation })) {
      cooldown.clear()
      setEmail('')
      setStep('done')
    }
  }

  if (step === 'done') {
    return <Completion title="密码已重置" description="请使用新密码登录。" link="返回登录" returnTo={returnTo} />
  }

  return (
    <>
      {step === 'send' ? (
        <>
          <PageTitle>找回密码</PageTitle>
          <p className="m-0 -mt-4 mb-6 wrap-anywhere text-[13px] text-muted-foreground">
            输入注册邮箱，获取重置密码的验证码。
          </p>
          <form
            method="post"
            noValidate
            aria-busy={request.pending !== null}
            onChange={() => {
              request.clearError()
              setAttemptedAddress('')
            }}
            onSubmit={send}
          >
            <FieldGroup className="gap-[18px]">
              <EmailField
                ref={emailInput}
                id="forgot-email"
                label="注册邮箱"
                defaultValue={email}
                readOnly={request.pending !== null}
                onChange={event => cooldown.clear(normalizeAccountEmail(event.currentTarget.value))}
                error={request.fieldError('email')}
              />
              <FormError message={request.formError} />
              <Button
                className={actionLayout}
                size="lg"
                type="submit"
                disabled={!request.ready || request.pending !== null || cooldown.seconds > 0}
              >
                {request.pending === 'send'
                  ? '发送中…'
                  : cooldown.seconds > 0
                    ? `${cooldown.seconds} 秒后重发`
                    : '发送验证码'}
              </Button>
              {canEnterCode && (
                <Button variant="link" type="button" onClick={enterReceivedCode}>
                  已收到验证码
                </Button>
              )}
            </FieldGroup>
          </form>
        </>
      ) : (
        <>
          <PageTitle>设置新密码</PageTitle>
          <p className="m-0 -mt-4 mb-6 flex items-baseline gap-2 text-[13px] text-muted-foreground">
            <span className="wrap-anywhere">{email}</span>
            <Button
              variant="link"
              size="xs"
              className={linkLayout}
              type="button"
              disabled={request.pending !== null}
              onClick={changeAddress}
            >
              更换邮箱
            </Button>
          </p>
          <form
            ref={resetForm}
            method="post"
            data-long-form=""
            noValidate
            aria-busy={request.pending !== null}
            onChange={request.clearError}
            onSubmit={reset}
          >
            <FieldGroup className="gap-[18px]">
              <CodeField
                ref={codeInput}
                id="reset-code"
                error={request.fieldError('code')}
                readOnly={saving}
                action={
                  <CodeButton
                    initialLabel="重新发送"
                    pending={request.pending}
                    ready={request.ready}
                    seconds={cooldown.seconds}
                    onClick={resend}
                  />
                }
              />
              <InputField
                id="new-password"
                name="password"
                label="新密码"
                type="password"
                placeholder="设置新密码"
                autoComplete="new-password"
                error={request.fieldError('password')}
                readOnly={saving}
                reveal
                required
              />
              <InputField
                id="confirm-password"
                name="confirmation"
                label="确认新密码"
                type="password"
                placeholder="再次输入新密码"
                autoComplete="new-password"
                error={request.fieldError('confirmation')}
                readOnly={saving}
                required
              />
              <FormError message={request.formError} />
              <Button
                className={actionLayout}
                size="lg"
                type="submit"
                disabled={!request.ready || request.pending !== null}
              >
                {saving ? '重置中…' : '重置密码'}
              </Button>
            </FieldGroup>
          </form>
        </>
      )}
      <ReturnLink returnTo={returnTo} />
    </>
  )
}

function LoginForbidden() {
  return (
    <Completion title="账号已禁用" description="如需恢复登录权限，请联系站点管理员。" link="返回登录" returnTo="" />
  )
}

const views = {
  login: Login,
  'login-forbidden': LoginForbidden,
  register: Register,
  profile: Profile,
  'forgot-password': ForgotPassword,
}

export default function AccountPage({ input }: { input: AccountViewProps & { page: AccountPageView } }) {
  const { page, returnTo, profile } = input
  const View = views[page]
  return (
    <main
      className="user-center-page grid min-h-svh min-w-0 items-center justify-items-center bg-background text-sm leading-normal text-foreground antialiased scheme-light motion-reduce:[&_*]:transition-none"
      data-ui-theme="site"
    >
      <section className="w-full max-w-[344px] min-w-0" aria-labelledby="account-title">
        <View returnTo={returnTo} profile={profile} />
      </section>
    </main>
  )
}
