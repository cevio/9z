'use client'

import { AuthorizationScene, authStartLocation } from '@9z/auth-center-shared/scene'
import { AccountMenu } from '@9z/home-shared/account-menu'
import { Alert, AlertDescription } from '@9z/ui-shared/alert'
import { Button } from '@9z/ui-shared/button'
import { ButtonLink } from '@9z/ui-shared/button-link'
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from '@9z/ui-shared/field'
import { Input } from '@9z/ui-shared/input'
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
  InputGroupText,
  InputGroupTextarea,
} from '@9z/ui-shared/input-group'
import { Separator } from '@9z/ui-shared/separator'
import { SiteAvatar, SitePageHeader } from '@9z/ui-shared/site-header'
import { Spinner } from '@9z/ui-shared/spinner'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@9z/ui-shared/tabs'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@9z/ui-shared/tooltip'
import ArrowUpRight from 'lucide-react/icons/arrow-up-right'
import Camera from 'lucide-react/icons/camera'
import Check from 'lucide-react/icons/check'
import Globe from 'lucide-react/icons/globe'
import ImageIcon from 'lucide-react/icons/image'
import Link2 from 'lucide-react/icons/link-2'
import UserRound from 'lucide-react/icons/user-round'
import KeyRound from 'lucide-react/icons/key-round'
import X from 'lucide-react/icons/x'
import { type ChangeEvent, type FormEvent, useRef, useState } from 'react'
import type { EditableProfile, ProfilePageData } from '../http/account-page.js'
import { profileLimits } from '../protocol/account-rules.js'
import { useAccountRequest } from './account-request.js'
import { PasskeyPanel } from './passkey-panel.js'
import './account-utilities.css'

type FieldName = Exclude<keyof EditableProfile, 'userId'>
type ProfileFields = Record<FieldName, string>
const labels = { nick_name: '昵称', avatar_url: '头像地址', bio: '个人简介', website_url: '个人网站' }
const fields = Object.keys(labels) as FieldName[]

function webUrl(value: string) {
  const url = URL.parse(value)
  return url && (url.protocol === 'https:' || url.protocol === 'http:') ? url : null
}

function Website({ address }: { address: string }) {
  const link = webUrl(address)
  if (!link) return null
  return (
    <ButtonLink
      variant="link"
      href={link.href}
      target="_blank"
      rel="noreferrer"
      className="h-auto min-h-7 max-w-full justify-start gap-1.5 px-0 py-0 text-left text-[13px] font-normal has-[>svg]:px-0"
    >
      <Link2 aria-hidden="true" className="size-4 text-muted-foreground" />
      <span className="min-w-0 truncate">
        {link.hostname.replace(/^www\./u, '') + (link.pathname === '/' ? '' : link.pathname)}
      </span>
      <ArrowUpRight aria-hidden="true" className="size-3.5 text-muted-foreground" />
    </ButtonLink>
  )
}

export default function ProfilePage({ data }: { data: ProfilePageData }) {
  const { title, links, account, profile, passkeys } = data
  const request = useAccountRequest('profile')
  const [tab, setTab] = useState('basic')
  const avatarInput = useRef<HTMLInputElement>(null)
  const [saved, setSaved] = useState<ProfileFields>(() => ({
    nick_name: profile.nick_name ?? '',
    avatar_url: profile.avatar_url ?? '',
    bio: profile.bio ?? '',
    website_url: profile.website_url ?? '',
  }))
  const [draft, setDraft] = useState(saved)
  const [picture, setPicture] = useState(saved.avatar_url)
  const [failed, setFailed] = useState(false)
  const [done, setDone] = useState(false)
  const dirty = fields.some(name => draft[name] !== saved[name])
  const saving = request.pending === 'save'
  const member = { ...account, name: saved.nick_name || account.name, avatarUrl: saved.avatar_url || null }

  function change(name: FieldName, value: string) {
    setDraft(current => ({ ...current, [name]: value }))
    if (name === 'avatar_url' && !value.trim()) setPicture('')
    setDone(false)
    request.clearError()
  }

  function restore() {
    setDraft(saved)
    setPicture(saved.avatar_url)
    setDone(false)
    request.clearError()
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    if (!request.check(form)) return
    const next = { ...draft }
    for (const name of fields) next[name] = draft[name].trim()
    for (const name of ['avatar_url', 'website_url'] as const) {
      if (next[name] && !webUrl(next[name])) {
        request.reject(form, '请输入以 http:// 或 https:// 开头的完整地址。', name)
        return
      }
    }
    const result = await request.run(form, 'save', { ...next, expectedUserId: profile.userId })
    if (!result) return
    setSaved(next)
    setDraft(next)
    setPicture(next.avatar_url)
    setDone(true)
  }

  function editField(name: FieldName) {
    const error = request.fieldError(name)
    const input = {
      id: name,
      name,
      value: draft[name],
      readOnly: saving,
      'aria-invalid': !!error,
      'aria-describedby': error ? `${name}-error` : undefined,
      onChange: (event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => change(name, event.target.value),
    }
    const avatar = name === 'avatar_url'
    const Icon = avatar ? ImageIcon : Globe
    return (
      <Field key={name} data-invalid={!!error} className="min-w-0 gap-2.5">
        <FieldLabel htmlFor={name} className="w-fit leading-5">
          {labels[name]}
        </FieldLabel>
        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
          {name === 'nick_name' ? (
            <Input
              {...input}
              maxLength={profileLimits.nickname}
              autoComplete="nickname"
              required
              placeholder="输入昵称"
              className="h-10 sm:text-sm"
            />
          ) : name === 'bio' ? (
            <InputGroup className="min-h-28">
              <InputGroupTextarea
                {...input}
                maxLength={profileLimits.bio}
                rows={3}
                placeholder="简单介绍一下自己"
                className="min-h-20 py-2.5 leading-6 sm:text-sm"
              />
              <InputGroupAddon align="block-end" className="justify-end pt-0 pb-2">
                <InputGroupText className="text-xs tabular-nums">
                  {draft.bio.length} / {profileLimits.bio}
                </InputGroupText>
              </InputGroupAddon>
            </InputGroup>
          ) : (
            <InputGroup className="h-10">
              <InputGroupInput
                {...input}
                ref={avatar ? avatarInput : undefined}
                type="url"
                maxLength={profileLimits.url}
                autoComplete={avatar ? 'off' : 'url'}
                spellCheck={false}
                autoCapitalize="none"
                placeholder={avatar ? '粘贴头像图片地址' : 'https://'}
                className="sm:text-sm"
                onBlur={avatar ? () => setPicture(webUrl(draft.avatar_url) ? draft.avatar_url.trim() : '') : undefined}
              />
              <InputGroupAddon>
                <Icon aria-hidden="true" strokeWidth={1.7} />
              </InputGroupAddon>
              {avatar && draft.avatar_url && (
                <InputGroupAddon align="inline-end">
                  <InputGroupButton
                    aria-label="清除头像"
                    title="清除头像"
                    size="icon-sm"
                    disabled={saving}
                    onClick={() => {
                      change('avatar_url', '')
                      avatarInput.current?.focus()
                    }}
                  >
                    <X aria-hidden="true" />
                  </InputGroupButton>
                </InputGroupAddon>
              )}
            </InputGroup>
          )}
          <FieldError id={`${name}-error`}>{error}</FieldError>
          {!error && avatar && picture && picture === draft.avatar_url.trim() && failed && (
            <FieldDescription role="status" className="text-xs">
              图片未能加载，暂时显示默认头像。
            </FieldDescription>
          )}
        </div>
      </Field>
    )
  }

  return (
    <div data-ui-theme="site" className="[body:has(&)]:m-0 bg-background font-home text-foreground antialiased">
      <div className="mx-auto box-border flex min-h-dvh w-[calc(100%-2.75rem)] max-w-[60rem] min-w-0 flex-col wrap-anywhere sm:w-[88%]">
        <SitePageHeader
          title={title}
          links={links}
          currentPath={account.profileHref}
          account={<AccountMenu account={member} />}
        />
        <main
          id="main"
          tabIndex={-1}
          className="min-w-0 pt-5 pb-10 sm:pt-10 lg:pt-14 sm:[@media(max-height:810px)]:pt-6!"
        >
          <Tabs value={tab} onValueChange={setTab} className="gap-0">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h1
                id="profile-title"
                className="m-0 text-[1.5rem] leading-9 font-semibold tracking-tight sm:text-[1.65rem]"
              >
                个人信息
              </h1>

              {passkeys && (
                <TabsList aria-label="个人信息" className="max-sm:h-10 max-[364px]:w-full">
                  <TabsTrigger value="basic" className="px-2.5">
                    <UserRound aria-hidden="true" />
                    基本资料
                  </TabsTrigger>
                  <TabsTrigger value="keys" className="px-2.5">
                    <KeyRound aria-hidden="true" />
                    通行密钥
                  </TabsTrigger>
                </TabsList>
              )}
            </div>
            <Separator className="mt-5 mb-6 md:mb-9" />
            <div className="grid min-w-0 grid-cols-1 items-start gap-7 md:grid-cols-[minmax(0,1fr)_minmax(0,2fr)] md:gap-14 lg:gap-24">
              <section
                aria-label="资料预览"
                className="flex min-w-0 items-center gap-5 md:flex-col md:items-start md:gap-0"
              >
                <div className="relative flex w-fit shrink-0">
                  <SiteAvatar
                    src={picture}
                    className="size-16 md:size-24"
                    onLoadingStatusChange={status => setFailed(status === 'error')}
                  />
                  <TooltipProvider>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <Button
                          type="button"
                          aria-label="更换头像"
                          variant="outline"
                          size="icon-sm"
                          className="absolute -right-1 -bottom-1 rounded-full bg-background shadow-xs md:right-0 md:bottom-0"
                          onClick={() => {
                            if (tab === 'basic') return avatarInput.current?.focus()
                            setTab('basic')
                            requestAnimationFrame(() => avatarInput.current?.focus())
                          }}
                        >
                          <Camera aria-hidden="true" />
                        </Button>
                      </TooltipTrigger>
                      <TooltipContent data-ui-theme="site">更换头像</TooltipContent>
                    </Tooltip>
                  </TooltipProvider>
                </div>
                <div className="min-w-0 max-w-full md:mt-5">
                  <h2 className="m-0 wrap-anywhere text-lg leading-snug font-semibold tracking-tight md:text-[23px]">
                    {draft.nick_name.trim() || '未填写昵称'}
                  </h2>
                  <p className="m-0 mt-1 wrap-anywhere text-[13px] leading-5 text-muted-foreground md:text-sm">
                    {account.email}
                  </p>
                </div>
                <div className="hidden min-w-0 max-w-full flex-col items-start gap-3 pt-5 md:flex">
                  {draft.bio.trim() && (
                    <p className="m-0 line-clamp-6 text-sm leading-6 whitespace-pre-line text-foreground/75 wrap-anywhere">
                      {draft.bio.trim()}
                    </p>
                  )}
                  <Website address={draft.website_url} />
                </div>
              </section>
              {passkeys && (
                <TabsContent value="keys" forceMount className="min-w-0 data-[state=inactive]:hidden">
                  <PasskeyPanel expectedUserId={profile.userId} initialKeys={passkeys} active={tab === 'keys'} />
                </TabsContent>
              )}
              <TabsContent
                value="basic"
                forceMount
                className="min-w-0 data-[state=inactive]:hidden"
                role={!passkeys ? 'region' : 'tabpanel'}
                aria-labelledby={!passkeys ? 'profile-title' : undefined}
              >
                <form
                  className="min-w-0"
                  method="post"
                  aria-labelledby="profile-title"
                  aria-busy={saving}
                  noValidate
                  onSubmit={submit}
                >
                  <FieldGroup className="gap-[1.375rem]">
                    {fields.map(editField)}
                    {request.formError && (
                      <Alert variant="destructive">
                        <AlertDescription>
                          {request.formError}
                          {request.errorStatus === 401 && (
                            <ButtonLink
                              variant="link"
                              size="sm"
                              href={authStartLocation(AuthorizationScene.Web, account.profileHref)}
                              target="_self"
                            >
                              返回登录
                            </ButtonLink>
                          )}
                          {request.errorStatus === 409 && (
                            <ButtonLink variant="link" size="sm" href={account.profileHref} target="_self">
                              重新加载资料
                            </ButtonLink>
                          )}
                        </AlertDescription>
                      </Alert>
                    )}
                    <div className="flex min-h-9 flex-wrap items-center justify-end gap-2">
                      <div
                        className="mr-auto flex items-center gap-1.5 text-[13px] text-muted-foreground"
                        role="status"
                      >
                        {done && (
                          <>
                            <Check className="size-4" aria-hidden="true" />
                            已保存
                          </>
                        )}
                        {dirty && !saving && (
                          <>
                            <span className="size-1.5 rounded-full bg-site-current" />
                            未保存
                          </>
                        )}
                      </div>
                      {dirty && (
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          onClick={restore}
                          className="text-muted-foreground hover:bg-transparent hover:text-foreground max-sm:min-h-10"
                          disabled={saving}
                        >
                          还原
                        </Button>
                      )}
                      <Button type="submit" className="max-sm:min-h-10" disabled={!request.ready || saving}>
                        {saving && <Spinner aria-hidden="true" />}保存更改
                      </Button>
                    </div>
                  </FieldGroup>
                </form>
              </TabsContent>
            </div>
          </Tabs>
        </main>
      </div>
    </div>
  )
}
