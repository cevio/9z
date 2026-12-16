'use client'

import { AccountMenu } from '@9z/home-shared/account-menu'
import { SiteFooter, footerLink } from '@9z/home-shared/site-footer'
import { Button } from '@9z/ui-shared/button'
import { ButtonLink } from '@9z/ui-shared/button-link'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@9z/ui-shared/dropdown-menu'
import { SitePageHeader } from '@9z/ui-shared/site-header'
import ArrowUp from 'lucide-react/icons/arrow-up'
import ChevronDown from 'lucide-react/icons/chevron-down'
import Menu from 'lucide-react/icons/menu'
import type { ReactNode } from 'react'
import type { LinesData } from '../protocol/views.js'
import { blogPath } from '../protocol/routes.js'
import { BlogSearch } from './search.js'
import './blog.css'

type Props = Pick<LinesData, 'site' | 'navigation' | 'account' | 'path'> & { children: ReactNode }

function BlogNavigation({ navigation, path }: Pick<Props, 'navigation' | 'path'>) {
  const links = [
    { title: '文章', href: blogPath() },
    { title: '归档', href: blogPath('archives') },
    ...navigation.map(p => ({ title: p.title, href: blogPath(`pages/${p.slug}`) })),
    { title: '友链', href: blogPath('friends') },
  ]
  const [pathname] = path.split('?')
  const current = links.find(link => link.href === pathname) ?? links[0]
  return (
    <div className="flex min-w-0 items-center justify-between gap-3 border-b">
      <nav aria-label="博客导航" className="hidden min-w-0 flex-wrap gap-x-6 text-sm sm:flex lg:gap-x-8">
        {links.map(link => (
          <a
            key={link.href}
            href={link.href}
            aria-current={current === link ? 'page' : undefined}
            className="relative flex min-h-12 min-w-0 items-center text-muted-foreground transition-colors hover:text-foreground aria-[current=page]:font-semibold aria-[current=page]:text-foreground aria-[current=page]:after:absolute aria-[current=page]:after:inset-x-0 aria-[current=page]:after:-bottom-px aria-[current=page]:after:h-0.5 aria-[current=page]:after:bg-primary"
          >
            {link.title}
          </a>
        ))}
      </nav>
      <div className="min-w-0 sm:hidden">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              size="sm"
              aria-label="展开导航"
              className="h-12 max-w-full has-[>svg]:px-0 hover:bg-transparent"
            >
              <Menu />
              <span className="truncate">{current.title}</span>
              <ChevronDown />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" data-ui-theme="site" aria-label="博客导航" className="w-48 font-home">
            <DropdownMenuGroup>
              {links.map(link => (
                <DropdownMenuItem key={link.href} asChild>
                  <a
                    className="min-h-10 wrap-anywhere aria-[current=page]:font-semibold"
                    aria-current={current === link ? 'page' : undefined}
                    href={link.href}
                  >
                    {link.title}
                  </a>
                </DropdownMenuItem>
              ))}
            </DropdownMenuGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      <BlogSearch key={path} />
    </div>
  )
}

export function Frame({ site, navigation, path, account, children }: Props) {
  return (
    <div data-ui-theme="site" data-lines="" className="min-h-dvh bg-background font-home text-foreground antialiased">
      <div className="mx-auto flex min-h-dvh w-[calc(100%-2.5rem)] min-w-0 max-w-[66rem] flex-col wrap-anywhere sm:w-[88%]">
        <SitePageHeader
          title={site.name}
          links={site.links}
          currentPath={blogPath()}
          account={<AccountMenu account={account} />}
        />
        <BlogNavigation navigation={navigation} path={path} />
        <main id="main" tabIndex={-1} className="min-w-0 flex-1 pt-8 pb-20 focus:outline-none sm:pt-12">
          {children}
        </main>
        <footer className="@container/page mt-auto border-t pt-6 pb-12">
          <SiteFooter
            site={site}
            backToTop={
              <ButtonLink href="#top" variant="ghost" className={footerLink}>
                返回顶部
                <ArrowUp data-icon="inline-end" />
              </ButtonLink>
            }
          />
        </footer>
      </div>
    </div>
  )
}
