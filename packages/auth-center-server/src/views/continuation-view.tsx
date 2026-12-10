'use client'

import { ButtonLink } from '@9z/ui-shared/button-link'
import ArrowRightIcon from 'lucide-react/icons/arrow-right'
import CheckIcon from 'lucide-react/icons/check'
import type { AuthorizationContinueView } from '../protocol/authorization-protocol.js'
import './continuation.css'

export default function ContinuationView({ input }: { input: AuthorizationContinueView }) {
  const { href, actionLabel = '继续', context } = input
  return (
    <main
      className="[body:has(&)]:m-0 box-border flex min-h-svh flex-col items-center justify-center bg-background px-6 py-14 font-sans text-sm text-foreground max-sm:justify-start max-sm:pt-24"
      data-ui-theme="site"
    >
      <section className="flex w-full max-w-86 min-w-0 flex-col gap-4" aria-labelledby="auth-continue-title">
        <div className="mb-2.5 grid justify-items-center gap-4 text-center">
          <span
            className="box-border grid size-12 place-items-center rounded-full border border-border bg-surface shadow-xs"
            aria-hidden="true"
          >
            <CheckIcon className="size-5" />
          </span>
          <h1 id="auth-continue-title" className="m-0 text-3xl font-semibold tracking-tight sm:text-4xl">
            已登录
          </h1>
        </div>
        {context && (
          <dl className="m-0 grid grid-cols-[auto_minmax(0,1fr)] gap-3 rounded-lg border border-border bg-surface px-3.5 py-2.5">
            <dt className="text-muted-foreground">{context.label}</dt>
            <dd className="m-0 text-end wrap-anywhere">{context.value}</dd>
          </dl>
        )}
        <ButtonLink href={href} size="lg" className="relative box-border min-h-[46px] w-full">
          {actionLabel}
          <ArrowRightIcon data-icon="inline-end" className="absolute end-4" aria-hidden="true" />
        </ButtonLink>
      </section>
    </main>
  )
}
