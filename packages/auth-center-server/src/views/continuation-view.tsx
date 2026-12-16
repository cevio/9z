'use client'

import type { AuthorizationContinueView } from '@9z/auth-center-shared'
import { ButtonLink } from '@9z/ui-shared/button-link'
import { Field, FieldGroup } from '@9z/ui-shared/field'
import { FormPage, FormPageHeader } from '@9z/ui-shared/form-page'
import './continuation.css'

export default function ContinuationView({ input }: { input: AuthorizationContinueView & { siteName: string } }) {
  const { href, actionLabel = '继续', context } = input
  return (
    <FormPage>
      <section aria-labelledby="auth-continue-title">
        <FieldGroup>
          <FormPageHeader siteName={input.siteName} id="auth-continue-title" title="已登录">
            {context ? (
              <>
                {context.label} {context.value}
              </>
            ) : (
              `点击「${actionLabel}」${href === '/' ? '前往首页' : '返回之前的页面'}。`
            )}
          </FormPageHeader>
          <Field>
            <ButtonLink href={href}>{actionLabel}</ButtonLink>
          </Field>
        </FieldGroup>
      </section>
    </FormPage>
  )
}
