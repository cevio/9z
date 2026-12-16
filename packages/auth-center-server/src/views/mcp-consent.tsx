'use client'

import { mcpPaths } from '@9z/mcp-shared/paths'
import { Alert, AlertDescription } from '@9z/ui-shared/alert'
import { Badge } from '@9z/ui-shared/badge'
import { Button } from '@9z/ui-shared/button'
import { CheckboxGroups } from '@9z/ui-shared/checkbox-groups'
import { Field, FieldDescription, FieldError, FieldGroup } from '@9z/ui-shared/field'
import { FormPage, FormPageHeader } from '@9z/ui-shared/form-page'
import { Spinner } from '@9z/ui-shared/spinner'
import CircleAlert from 'lucide-react/icons/circle-alert'
import ShieldCheck from 'lucide-react/icons/shield-check'
import { useRef, useState } from 'react'
import type { ConsentView } from '../models/oauth.model.js'

function focusNotice(element: HTMLDivElement | null) {
  element?.focus()
}

export default function McpConsent({ input }: { input: ConsentView }) {
  const [selected, setSelected] = useState(input.selected)
  const [pending, setPending] = useState<string | null>(null)
  const busy = pending !== null
  const lock = useRef(false)
  const groups = input.groups.map(g => ({
    id: g.namespace,
    label: g.title,
    items: g.permissions.map(p => ({
      id: p.scope,
      label: p.title,
      description: (
        <>
          {p.description}
          {p.risk === 'high' && (
            <Badge variant="outline" className="ml-2 text-destructive">
              高风险
            </Badge>
          )}
        </>
      ),
    })),
  }))
  return (
    <FormPage className="max-w-md">
      <form
        method="post"
        action={mcpPaths.authorize}
        aria-labelledby="consent-title"
        aria-busy={busy}
        className="wrap-anywhere"
        onSubmit={event => {
          if (lock.current) {
            event.preventDefault()
            return
          }
          lock.current = true
          const { submitter } = event.nativeEvent as SubmitEvent
          if (submitter instanceof HTMLButtonElement) setPending(submitter.value)
        }}
      >
        <input type="hidden" name="request" value={input.ref} />
        <input type="hidden" name="proof" value={input.proof} />
        {selected.map(scope => (
          <input type="hidden" name="scope" value={scope} key={scope} />
        ))}
        <FieldGroup>
          <FormPageHeader id="consent-title" icon={ShieldCheck} title={`「${input.client}」请求访问你的账户`}>
            应用名称由客户端提供，请核对以下信息。
          </FormPageHeader>
          <dl className="m-0 grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 text-sm">
            <dt className="text-muted-foreground">当前账号</dt>
            <dd className="m-0 text-end">{input.account}</dd>
            <dt className="text-muted-foreground">回调主机</dt>
            <dd className="m-0 text-end">{input.host}</dd>
            <dt className="text-muted-foreground">目标资源</dt>
            <dd className="m-0 text-end">{input.resource}</dd>
          </dl>
          {input.changed && (
            <Alert variant="destructive" tabIndex={-1} ref={focusNotice}>
              <CircleAlert aria-hidden="true" />
              <AlertDescription>权限已变化，请重新确认。</AlertDescription>
            </Alert>
          )}
          {input.previous && (
            <Alert role="note">
              <CircleAlert aria-hidden="true" />
              <AlertDescription>本次同意会替换上次授权，未勾选的权限将被移除。</AlertDescription>
            </Alert>
          )}
          {groups.length ? (
            <CheckboxGroups groups={groups} value={selected} onChange={setSelected} disabled={busy} />
          ) : (
            <Alert>
              <CircleAlert aria-hidden="true" />
              <AlertDescription>当前账号没有可授予此应用的权限。</AlertDescription>
            </Alert>
          )}
          <Field>
            {groups.length > 0 &&
              (selected.length ? (
                <FieldDescription>
                  授权后，{input.client}可通过 MCP 和对应的 HTTP API 执行你勾选的操作。
                </FieldDescription>
              ) : (
                <FieldError>至少选择一项权限才能同意授权。</FieldError>
              ))}
            <div className="grid grid-cols-2 gap-3">
              <Button type="submit" name="decision" value="deny" variant="outline" aria-disabled={busy}>
                {pending === 'deny' && <Spinner data-icon="inline-start" aria-hidden="true" />}
                拒绝
              </Button>
              <Button
                type="submit"
                name="decision"
                value="approve"
                disabled={!selected.length}
                aria-disabled={busy || !selected.length}
              >
                {pending === 'approve' && <Spinner data-icon="inline-start" aria-hidden="true" />}
                同意授权
              </Button>
            </div>
          </Field>
        </FieldGroup>
      </form>
    </FormPage>
  )
}
