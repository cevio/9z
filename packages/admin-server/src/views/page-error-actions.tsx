'use client'

import { Button } from '@9z/ui-shared/button'
import { ButtonLink } from '@9z/ui-shared/button-link'
import './control-navigation.css'

const actionSize = 'h-10 px-3.5 max-[540px]:h-11'

function goBack() {
  if (document.referrer && window.history.length > 1) {
    window.history.back()
  } else {
    window.location.assign('/')
  }
}

export default function PageErrorActions({ canRetry }: { canRetry: boolean }) {
  return (
    <div className="mt-6 flex flex-wrap gap-2.5 max-[540px]:mt-5">
      {canRetry && (
        <Button type="button" className={actionSize} onClick={() => window.location.reload()}>
          重新加载
        </Button>
      )}
      <ButtonLink href="/" variant={canRetry ? 'outline' : 'default'} className={actionSize}>
        返回首页
      </ButtonLink>
      {!canRetry && (
        <Button type="button" variant="outline" className={actionSize} onClick={goBack}>
          返回上一页
        </Button>
      )}
    </div>
  )
}
