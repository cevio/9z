import { pageTitle, type SiteBrand } from '@9z/home-shared/site'
import { Card, CardContent } from '@9z/ui-shared/card'
import { ControlShell, type ControlShellProps } from './control-shell.js'
import PageErrorActions from './page-error-actions.js'

const badRequest = ['请求有误', '请检查页面地址，或返回上一页后再试。'] as const
const serverError = ['页面出错了', '服务器在处理请求时出现了问题。'] as const

const copyByStatus: Readonly<Partial<Record<number, readonly [heading: string, description: string]>>> = {
  403: ['没有访问权限', '当前账号无权访问此页面。如需访问，请联系站点管理员。'],
  404: ['页面不存在', '链接可能已失效，或页面已被移动。'],
  502: ['页面暂时无法加载', '服务返回了异常响应，请稍后重试。'],
  503: ['服务暂时不可用', '网站暂时无法处理请求，请稍后再试。'],
  504: ['页面响应超时', '等待服务器响应的时间过长，请稍后再试。'],
}

export default function PageError({
  input: { status, brand, shell },
}: {
  input: { status: number; brand: SiteBrand; shell?: ControlShellProps }
}) {
  const canRetry = status >= 500
  const [heading, description] = copyByStatus[status] ?? (canRetry ? serverError : badRequest)

  const content = (
    <div
      data-page-error={status}
      data-ui-theme={shell ? undefined : 'site'}
      className="grid min-h-svh data-[page-error=403]:min-h-[65svh] box-border place-items-center bg-background px-[clamp(16px,5vw,40px)] py-[clamp(28px,7vh,76px)] font-sans text-foreground antialiased max-[540px]:py-7"
    >
      <Card
        as="section"
        aria-labelledby="error-title"
        aria-describedby="error-description"
        className="grid w-full max-w-[720px] box-border grid-cols-[minmax(160px,216px)_minmax(0,1fr)] gap-[clamp(22px,4vw,38px)] overflow-visible rounded-[calc(var(--radius)+5px)] border border-solid border-border p-4 text-base shadow-xs ring-0 max-[540px]:grid-cols-1 max-[540px]:gap-0 max-[540px]:p-3"
      >
        <p
          key="status"
          className="m-0 grid min-h-[212px] place-items-center rounded-lg bg-muted/70 font-mono text-[clamp(54px,8vw,76px)] leading-none font-semibold tracking-[-0.075em] text-foreground/80 tabular-nums max-[540px]:min-h-[108px]"
        >
          <span key="label" className="sr-only">
            错误{' '}
          </span>
          <span key="code" className="pe-[0.075em]">
            {status}
          </span>
        </p>
        <CardContent
          key="details"
          className="min-w-0 self-center px-0 py-6 pe-[clamp(4px,2vw,18px)] max-[540px]:px-2.5 max-[540px]:pb-3"
        >
          <h1
            key="heading"
            id="error-title"
            className="m-0 text-[clamp(24px,3.3vw,32px)] leading-tight font-semibold tracking-[-0.045em] text-balance"
          >
            {heading}
          </h1>
          <p
            key="description"
            id="error-description"
            className="m-0 mt-3 max-w-[29em] text-[15px] leading-[1.75] text-muted-foreground"
          >
            {description}
          </p>
          <PageErrorActions key="actions" canRetry={canRetry} />
        </CardContent>
      </Card>
    </div>
  )
  return (
    <>
      <title key="title">{pageTitle(brand, `${status} ${heading}`)}</title>
      {shell ? (
        <ControlShell key="shell" {...shell} title={heading}>
          {content}
        </ControlShell>
      ) : (
        <main key="main">{content}</main>
      )}
    </>
  )
}
