'use client'

import type { HomePageData } from '@9z/home-shared'
import { Button } from '@9z/ui-shared/button'
import { ButtonLink } from '@9z/ui-shared/button-link'
import { Sheet, SheetContent, SheetTitle } from '@9z/ui-shared/sheet'
import ChevronRight from 'lucide-react/icons/chevron-right'
import Menu from 'lucide-react/icons/menu'
import { useState } from 'react'

export function HomeNavigation({ links }: Pick<HomePageData, 'links'>) {
  const [open, setOpen] = useState(false)
  const items = [{ key: '/', href: '/', title: '首页' }, ...links]

  function navigation(mobile: boolean) {
    return items.map(({ key, href, title }) => (
      <ButtonLink
        key={key}
        href={href}
        aria-current={href === '/' ? 'page' : undefined}
        variant="ghost"
        className={
          mobile
            ? 'box-border h-auto min-h-11 w-full justify-between wrap-anywhere whitespace-normal'
            : 'relative box-border h-auto min-h-11 max-w-full whitespace-normal'
        }
        onClick={mobile ? () => setOpen(false) : undefined}
      >
        {title}
        {mobile ? (
          <ChevronRight aria-hidden="true" data-icon="inline-end" />
        ) : (
          href === '/' && (
            <span aria-hidden="true" className="absolute bottom-0 h-[3px] w-4 rounded-lg bg-site-current" />
          )
        )}
      </ButtonLink>
    ))
  }

  return (
    <>
      <div className="hidden flex-wrap items-center justify-end gap-x-3 gap-y-1 @[41rem]/nav:flex lg:gap-x-5">
        {navigation(false)}
      </div>
      <Button
        variant="ghost"
        size="icon"
        aria-label="导航菜单"
        aria-haspopup="dialog"
        aria-expanded={open}
        className="box-border min-h-11 min-w-11 cursor-pointer @[41rem]/nav:hidden"
        onClick={() => setOpen(true)}
      >
        <Menu aria-hidden="true" />
      </Button>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent
          data-ui-theme="site"
          closeLabel="关闭"
          className="w-[min(85%,33rem)] overflow-y-auto bg-background px-6 py-8 font-home antialiased sm:max-w-[33rem] sm:p-10"
        >
          <SheetTitle className="m-0 text-lg font-semibold">站点导航</SheetTitle>
          <nav className="mt-5 flex flex-col items-start gap-2" aria-label="移动导航">
            {navigation(true)}
          </nav>
        </SheetContent>
      </Sheet>
    </>
  )
}
