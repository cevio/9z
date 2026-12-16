'use client'

import { isLoginExpired } from '@9z/auth-center-shared/failure'
import { AuthorizationScene, authStartLocation, loginChallengePattern } from '@9z/auth-center-shared/scene'
import { Alert, AlertDescription } from '@9z/ui-shared/alert'
import { Button } from '@9z/ui-shared/button'
import { ButtonLink } from '@9z/ui-shared/button-link'
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from '@9z/ui-shared/field'
import { FormPage, FormPageHeader } from '@9z/ui-shared/form-page'
import { Input } from '@9z/ui-shared/input'
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from '@9z/ui-shared/input-group'
import { InputOTP, InputOTPGroup, InputOTPSeparator, InputOTPSlot, REGEXP_ONLY_DIGITS } from '@9z/ui-shared/input-otp'
import { Spinner } from '@9z/ui-shared/spinner'
import { userAccountForbiddenCode, userCenterLoginForbiddenPath, userCenterPagePath } from '@9z/user-center-shared'
import CircleAlert from 'lucide-react/icons/circle-alert'
import CircleCheck from 'lucide-react/icons/circle-check'
import Eye from 'lucide-react/icons/eye'
import EyeOff from 'lucide-react/icons/eye-off'
import type { ComponentProps, FormEvent, ReactNode } from 'react'
import { useCallback, useEffect, useRef, useState } from 'react'
import type { AccountPageView } from '../http/account-page.js'
import { normalizeAccountEmail, profileLimits, verificationCodeLength } from '../protocol/account-rules.js'
import { type RequestAction, requestError, useAccountRequest } from './account-request.js'
import './account-utilities.css'

type AccountViewProps = { returnTo: string }

const loginPath = userCenterPagePath('login')
const registerPath = userCenterPagePath('register')
const forgotPath = userCenterPagePath('forgot-password')

function accountLink(path: string, returnTo: string) {
  if (!returnTo || returnTo === '/') return path
  return `${path}?${new URLSearchParams({ returnTo })}`
}

function formValues(form: HTMLFormElement) {
  const values = new FormData(form)
  return (name: string) => String(values.get(name) ?? '')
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

type FieldProps = {
  id: string
  label: string
  action?: ReactNode
  error?: string
  note?: string
}

type InputProps = FieldProps &
  Omit<ComponentProps<'input'>, 'id' | 'name'> & {
    name: string
    reveal?: boolean
  }

function AccountField({ id, label, action, error, note, children }: FieldProps & { children: ReactNode }) {
  return (
    <Field data-invalid={error ? true : undefined}>
      <div className="flex items-center justify-between gap-2">
        <FieldLabel htmlFor={id}>{label}</FieldLabel>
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

function InputField({ id, name, label, action, error, note, reveal, type, ref, ...inputProps }: InputProps) {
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
    <AccountField id={id} label={label} action={action} error={error} note={note}>
      {reveal ? (
        <InputGroup>
          <InputGroupInput {...control} />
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
        <Input {...control} />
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

type CodeFieldProps = Pick<FieldProps, 'id' | 'action' | 'error' | 'note'> &
  Pick<ComponentProps<typeof InputOTP>, 'ref' | 'readOnly' | 'value' | 'onChange'>

function CodeField({ id, action, error, note, ...control }: CodeFieldProps) {
  const half = verificationCodeLength / 2
  function group(start: number) {
    return (
      <InputOTPGroup className="flex-1">
        {Array.from({ length: half }, (_, i) => start + i).map(index => (
          <InputOTPSlot key={index} index={index} className="flex-1" aria-invalid={error ? true : undefined} />
        ))}
      </InputOTPGroup>
    )
  }

  return (
    <AccountField id={id} label="邮箱验证码" action={action} error={error} note={note}>
      <InputOTP
        {...control}
        id={id}
        name="code"
        inputMode="numeric"
        pushPasswordManagerStrategy="none"
        pattern={REGEXP_ONLY_DIGITS}
        minLength={verificationCodeLength}
        maxLength={verificationCodeLength}
        autoComplete="one-time-code"
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : note ? `${id}-note` : undefined}
        required
      >
        {group(0)}
        <InputOTPSeparator aria-hidden="true" />
        {group(half)}
      </InputOTP>
    </AccountField>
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
      size="sm"
      className="px-0"
      type="button"
      disabled={!ready || pending !== null || seconds > 0}
      onClick={onClick}
    >
      {pending === 'send' ? '发送中…' : seconds > 0 ? `${seconds} 秒后重发` : initialLabel}
    </Button>
  )
}

function SubmitField({
  label,
  pending,
  disabled,
  error,
  children,
}: {
  label: string
  pending: boolean
  disabled?: boolean
  error?: string
  children?: ReactNode
}) {
  return (
    <Field>
      {error && (
        <Alert variant="destructive">
          <CircleAlert aria-hidden="true" />
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
      <Button type="submit" disabled={pending || disabled}>
        {pending && <Spinner data-icon="inline-start" aria-hidden="true" />}
        {label}
      </Button>
      {children}
    </Field>
  )
}

function ReturnLink({ returnTo }: AccountViewProps) {
  return (
    <ButtonLink
      variant="link"
      size="sm"
      className="px-0"
      href={authStartLocation(AuthorizationScene.Web, returnTo)}
      target="_self"
    >
      返回登录
    </ButtonLink>
  )
}

function Completion({
  title,
  description,
  link,
  returnTo,
  icon = CircleCheck,
}: AccountViewProps & { title: string; description: string; link: string; icon?: typeof CircleCheck }) {
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => heading.current?.focus(), [])
  return (
    <FieldGroup>
      <FormPageHeader id="account-title" icon={icon} title={title} ref={heading} tabIndex={-1}>
        {description}
      </FormPageHeader>
      <Field>
        <ButtonLink href={authStartLocation(AuthorizationScene.Web, returnTo)} target="_self">
          {link}
        </ButtonLink>
      </Field>
    </FieldGroup>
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
    const result = await run(current, 'check', { scene: AuthorizationScene.Web, params: { returnTo: returnTo || '/' } })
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
          return normalizeAccountEmail(current('email')) === email && current('password') === password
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
    if (result.redirectTo) {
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
    <form
      ref={form}
      aria-labelledby="account-title"
      method="post"
      noValidate
      aria-busy={busy}
      onChange={request.clearError}
      onSubmit={submit}
    >
      <FieldGroup>
        <FormPageHeader id="account-title" title="登录账号">
          还没有账号？{' '}
          <ButtonLink variant="link" size="sm" className="px-0" href={accountLink(registerPath, returnTo)}>
            注册账号
          </ButtonLink>
        </FormPageHeader>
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
            <ButtonLink variant="link" size="sm" className="px-0" href={accountLink(forgotPath, returnTo)}>
              忘记密码？
            </ButtonLink>
          }
          reveal
          required
        />
        <SubmitField
          pending={busy}
          error={request.formError}
          label={checking ? '检查登录状态…' : submitting ? '验证中…' : retrying ? '重试' : '登录'}
        />
      </FieldGroup>
    </form>
  )
}

function Register({ returnTo }: AccountViewProps) {
  const form = useRef<HTMLFormElement>(null)
  const code = useRef<HTMLInputElement>(null)
  const request = useAccountRequest('register')
  const [registered, setRegistered] = useState(false)
  const cooldown = useResendCooldown()
  const [sentTo, setSentTo] = useState('')
  const [digits, setDigits] = useState('')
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
      setDigits('')
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const currentForm = event.currentTarget
    if (!request.check(currentForm)) return
    const value = formValues(currentForm)
    const email = normalizeAccountEmail(value('email'))
    const result = await request.run(currentForm, 'save', {
      email,
      nick_name: value('nick_name').trim(),
      password: value('password'),
      code: value('code'),
    })
    if (result) setRegistered(true)
  }

  if (registered) {
    return <Completion title="注册成功" description="可以使用邮箱和密码登录。" link="前往登录" returnTo={returnTo} />
  }

  return (
    <form
      ref={form}
      method="post"
      aria-labelledby="account-title"
      noValidate
      aria-busy={request.pending !== null}
      onChange={request.clearError}
      onSubmit={submit}
    >
      <FieldGroup>
        <FormPageHeader id="account-title" title="注册账号">
          已有账号？ <ReturnLink returnTo={returnTo} />
        </FormPageHeader>
        <InputField
          id="register-nickname"
          name="nick_name"
          label="昵称"
          autoComplete="nickname"
          placeholder="输入昵称"
          maxLength={profileLimits.nickname}
          error={request.fieldError('nick_name')}
          readOnly={saving}
          required
        />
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
          value={digits}
          onChange={setDigits}
          error={request.fieldError('code')}
          readOnly={saving}
          note={sentTo && !request.fieldError('code') ? '验证码已发送，请查收邮件。' : undefined}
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
        <SubmitField
          label={saving ? '注册中…' : '注册并继续'}
          pending={saving}
          disabled={!request.ready || request.pending === 'send'}
          error={request.formError}
        />
      </FieldGroup>
    </form>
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

  const returnLink = (
    <FieldDescription className="text-center">
      <ReturnLink returnTo={returnTo} />
    </FieldDescription>
  )
  if (step === 'send') {
    return (
      <form
        key={step}
        method="post"
        aria-labelledby="account-title"
        noValidate
        aria-busy={request.pending !== null}
        onChange={() => {
          request.clearError()
          setAttemptedAddress('')
        }}
        onSubmit={send}
      >
        <FieldGroup>
          <FormPageHeader id="account-title" title="找回密码">
            输入注册邮箱，获取重置密码的验证码。
          </FormPageHeader>
          <EmailField
            ref={emailInput}
            id="forgot-email"
            label="注册邮箱"
            defaultValue={email}
            readOnly={request.pending !== null}
            onChange={event => cooldown.clear(normalizeAccountEmail(event.currentTarget.value))}
            error={request.fieldError('email')}
          />
          <SubmitField
            label={
              request.pending === 'send'
                ? '发送中…'
                : cooldown.seconds > 0
                  ? `${cooldown.seconds} 秒后重发`
                  : '发送验证码'
            }
            pending={request.pending === 'send'}
            disabled={!request.ready || cooldown.seconds > 0}
            error={request.formError}
          >
            {canEnterCode && (
              <Button variant="link" type="button" onClick={enterReceivedCode}>
                已收到验证码
              </Button>
            )}
            {returnLink}
          </SubmitField>
        </FieldGroup>
      </form>
    )
  }

  return (
    <form
      key={step}
      ref={resetForm}
      method="post"
      aria-labelledby="account-title"
      noValidate
      aria-busy={request.pending !== null}
      onChange={request.clearError}
      onSubmit={reset}
    >
      <FieldGroup>
        <FormPageHeader id="account-title" title="设置新密码">
          {email}{' '}
          <Button
            variant="link"
            size="sm"
            className="px-0"
            type="button"
            disabled={request.pending !== null}
            onClick={changeAddress}
          >
            更换邮箱
          </Button>
        </FormPageHeader>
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
        <SubmitField
          label={saving ? '重置中…' : '重置密码'}
          pending={saving}
          disabled={!request.ready || request.pending === 'send'}
          error={request.formError}
        >
          {returnLink}
        </SubmitField>
      </FieldGroup>
    </form>
  )
}

function LoginForbidden() {
  return (
    <Completion
      icon={CircleAlert}
      title="账号已禁用"
      description="如需恢复登录权限，请联系站点管理员。"
      link="返回登录"
      returnTo=""
    />
  )
}

const views = {
  login: Login,
  'login-forbidden': LoginForbidden,
  register: Register,
  'forgot-password': ForgotPassword,
}

export default function AccountPage({
  input,
}: {
  input: AccountViewProps & { page: Exclude<AccountPageView, 'profile'> }
}) {
  const { page, returnTo } = input
  const View = views[page]
  return (
    <FormPage>
      <View returnTo={returnTo} />
    </FormPage>
  )
}
