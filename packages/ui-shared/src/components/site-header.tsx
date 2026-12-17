import { cn } from 'cn'
import BadgeCheck from 'lucide-react/icons/badge-check'
import ChevronDown from 'lucide-react/icons/chevron-down'
import Menu from 'lucide-react/icons/menu'
import UserRound from 'lucide-react/icons/user-round'
import type { ComponentProps, ReactNode, Ref } from 'react'
import { Avatar, AvatarFallback, AvatarImage } from './avatar.js'
import { Button } from './button.js'
import { ButtonLink } from './button-link.js'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from './dropdown-menu.js'
import { Separator } from './separator.js'
import { SiteIcon } from './site-icon.js'

interface NavigationProps {
  currentPath?: string
  links: readonly { key: string; href: string; title: string }[]
  newTab?: boolean
}

const externalTab = { target: '_blank', rel: 'noreferrer' }

export function SiteBrand({ title }: { title: string }) {
  const [name, ...suffix] = title.split('.')
  return (
    <span className="flex min-w-0 items-center gap-2.5 text-site-name/none font-bold tracking-[-0.055em] @max-[17rem]/masthead:text-lg/none">
      <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground">
        <SiteIcon aria-hidden="true" className="size-[17px]" />
      </span>
      <span className="min-w-0">
        {name}
        <span className="text-site-mark empty:after:content-['.']">{suffix.length ? '.' : null}</span>
        {suffix.join('.')}
      </span>
    </span>
  )
}

interface SiteHeaderProps extends NavigationProps {
  id?: string
  navigationId?: string
  className?: string
  account: ReactNode
  children?: ReactNode
}

export function SiteHeader({ id, navigationId, className, account, children, ...navigation }: SiteHeaderProps) {
  return (
    <header
      id={id}
      className={cn(
        '@container/masthead box-border flex min-h-20 min-w-0 items-center justify-between gap-2 py-3 sm:min-h-[5.5rem] sm:gap-6',
        className,
      )}
    >
      {children}
      <div
        data-slot="home-menu"
        className="flex min-w-0 items-center rounded-[24px] border @max-[35rem]/masthead:shrink-0 @min-[35rem]/masthead:gap-5 @min-[35rem]/masthead:rounded-[20px] @min-[35rem]/masthead:pl-[18px]"
      >
        <nav id={navigationId} aria-label="站点导航" className="min-w-0">
          <SiteNavigation {...navigation} />
        </nav>
        <Separator orientation="vertical" className="data-[orientation=vertical]:h-4" />
        {account}
      </div>
    </header>
  )
}

type SitePageHeaderProps = Pick<SiteHeaderProps, 'account' | 'links'> & { title: string; currentPath: string }

export function SitePageHeader({ title, currentPath, links, account }: SitePageHeaderProps) {
  const Brand = currentPath === '/' ? 'h1' : 'div'
  return (
    <SiteHeader id="top" navigationId="home-navigation" links={links} currentPath={currentPath} account={account}>
      <a
        href="#main"
        className="sr-only text-inherit focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:bg-background focus:p-3"
      >
        跳到正文
      </a>
      <Brand className="m-0 min-w-0">
        <ButtonLink
          href="/"
          variant="ghost"
          className="h-auto min-h-11 max-w-full px-0 py-0 whitespace-normal hover:bg-transparent"
        >
          <SiteBrand title={title} />
        </ButtonLink>
      </Brand>
    </SiteHeader>
  )
}

export function siteNavigationItems(links: NavigationProps['links']) {
  return [{ key: '/', href: '/', title: '首页' }, ...links]
}

function SiteNavigation({ links, newTab, currentPath = '/' }: NavigationProps) {
  const items = siteNavigationItems(links)

  function navigation(mobile: boolean) {
    return items.map(({ key, href, title }) => {
      const current = href === currentPath
      const link = (
        <ButtonLink
          key={key}
          href={href}
          {...(newTab && externalTab)}
          aria-current={current ? 'page' : undefined}
          variant="ghost"
          size="sm"
          className={`h-auto min-w-0 max-w-full cursor-pointer gap-2 wrap-anywhere whitespace-normal transition-colors hover:bg-transparent ${
            current ? 'font-semibold' : 'text-foreground/70 hover:text-foreground'
          } ${
            mobile
              ? 'min-h-11 w-full justify-start px-3 text-left underline-offset-4 focus:bg-transparent focus:text-foreground data-highlighted:underline'
              : 'min-h-9 px-0 text-[13px] pointer-coarse:min-h-11'
          }`}
        >
          {current && (
            <span
              aria-hidden="true"
              className={`size-1.5 shrink-0 rounded-full bg-site-current ${mobile ? 'order-last ml-auto' : ''}`}
            />
          )}
          {title}
        </ButtonLink>
      )
      return mobile ? (
        <DropdownMenuItem key={key} asChild>
          {link}
        </DropdownMenuItem>
      ) : (
        link
      )
    })
  }

  return (
    <>
      <div className="hidden flex-wrap items-center gap-x-5 @min-[35rem]/masthead:flex">{navigation(false)}</div>
      <div className="@min-[35rem]/masthead:hidden">
        <DropdownMenu modal={false}>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
              aria-label="导航菜单"
              className="size-11 rounded-full hover:bg-transparent"
            >
              <Menu aria-hidden="true" className="size-[17px]" strokeWidth={1.8} />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            align="start"
            alignOffset={-1}
            sideOffset={9}
            collisionPadding={22}
            data-ui-theme="site"
            aria-label="站点导航"
            className="w-44 max-w-[85vw] rounded-xl font-home shadow-sm"
          >
            <DropdownMenuGroup>{navigation(true)}</DropdownMenuGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </>
  )
}

const triggerStyle = cn(
  'h-11 gap-1.5 rounded-r-full pl-2.5 pr-3 text-[13px] hover:bg-transparent has-[>svg]:pl-2.5 has-[>svg]:pr-3',
  '@min-[35rem]/masthead:h-[38px] @min-[35rem]/masthead:pl-0 @min-[35rem]/masthead:pr-[18px]',
  '@min-[35rem]/masthead:has-[>svg]:pl-0 @min-[35rem]/masthead:has-[>svg]:pr-[18px] pointer-coarse:h-11',
)

export function SiteAccountLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <ButtonLink href={href} target="_self" variant="ghost" size="sm" className={triggerStyle}>
      {children}
    </ButtonLink>
  )
}

interface SiteAvatarProps {
  src: string | null
  size?: ComponentProps<typeof Avatar>['size']
  className?: string
  onLoadingStatusChange?: ComponentProps<typeof AvatarImage>['onLoadingStatusChange']
}

export function SiteAvatar({ src, size, className, onLoadingStatusChange }: SiteAvatarProps) {
  return (
    <Avatar size={size} className={className} aria-hidden="true">
      {src && (
        <AvatarImage
          src={src}
          alt=""
          className="object-cover"
          referrerPolicy="no-referrer"
          onLoadingStatusChange={onLoadingStatusChange}
        />
      )}
      <AvatarFallback>
        <UserRound strokeWidth={1.65} className="size-1/2" />
      </AvatarFallback>
    </Avatar>
  )
}

interface MemberIdentityProps {
  name: string
  email: string
  avatarUrl: string | null
}

export function MemberIdentity({ name, email, avatarUrl }: MemberIdentityProps) {
  return (
    <>
      <Avatar className="rounded-lg">
        {avatarUrl && (
          <AvatarImage className="rounded-lg object-cover" src={avatarUrl} referrerPolicy="no-referrer" alt="" />
        )}
        <AvatarFallback className="rounded-lg" aria-hidden="true">
          <UserRound className="size-4" />
        </AvatarFallback>
      </Avatar>
      <div className="grid min-w-0 flex-1 text-left text-sm leading-tight">
        <span className="truncate font-medium">{name}</span>
        <span className="truncate text-xs">{email}</span>
      </div>
    </>
  )
}

interface MemberMenuProps extends MemberIdentityProps {
  profileHref: string
  newTab?: boolean
  onCloseAutoFocus?: ComponentProps<typeof DropdownMenuContent>['onCloseAutoFocus']
  children?: ReactNode
}

export function MemberMenuContent({
  name,
  email,
  avatarUrl,
  profileHref,
  newTab,
  children,
  ...position
}: MemberMenuProps & Pick<ComponentProps<typeof DropdownMenuContent>, 'side' | 'sideOffset' | 'alignOffset'>) {
  return (
    <DropdownMenuContent
      align="end"
      data-ui-theme="control"
      className="w-60 max-w-[calc(100vw-1rem)] rounded-lg"
      {...position}
    >
      <DropdownMenuGroup>
        <DropdownMenuLabel className="p-0 font-normal">
          <div className="flex items-center gap-2 px-1 py-1.5 text-left text-sm">
            <MemberIdentity name={name} email={email} avatarUrl={avatarUrl} />
          </div>
        </DropdownMenuLabel>
      </DropdownMenuGroup>
      <DropdownMenuSeparator />
      <DropdownMenuGroup>
        <DropdownMenuItem asChild>
          <a href={profileHref} {...(newTab && externalTab)}>
            <BadgeCheck aria-hidden="true" />
            修改个人信息
          </a>
        </DropdownMenuItem>
      </DropdownMenuGroup>
      {children && (
        <>
          <DropdownMenuSeparator />
          <DropdownMenuGroup>{children}</DropdownMenuGroup>
        </>
      )}
    </DropdownMenuContent>
  )
}

interface SiteMemberMenuProps extends MemberMenuProps {
  label: string
  triggerRef?: Ref<HTMLButtonElement>
  compact?: boolean
  disabled?: boolean
}

export function SiteMemberMenu({ label, triggerRef, compact, disabled, ...member }: SiteMemberMenuProps) {
  const { name, avatarUrl } = member
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size={compact ? 'icon-sm' : 'sm'}
          disabled={disabled}
          ref={triggerRef}
          aria-label={label}
          className={compact ? undefined : cn(triggerStyle, 'data-[state=open]:[&>svg]:rotate-180')}
        >
          <SiteAvatar src={avatarUrl} size="sm" />
          {!compact && (
            <>
              <span className="max-w-9 truncate @max-[20rem]/masthead:hidden @min-[35rem]/masthead:max-w-24">
                {name}
              </span>
              <ChevronDown
                aria-hidden="true"
                className="size-3.5 text-muted-foreground transition-transform motion-reduce:transition-none @max-[16rem]/masthead:hidden"
              />
            </>
          )}
        </Button>
      </DropdownMenuTrigger>
      <MemberMenuContent {...member} alignOffset={-1} sideOffset={9} />
    </DropdownMenu>
  )
}
