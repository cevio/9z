import { joinCookieHeaders, type PageCall, type PageErrorRenderer } from '@9z/gateway-shared'
import { optionalFrontNavigation } from '@9z/home-shared'
import { getUserAccount } from '@9z/user-center-shared/users'
import { readSidebarOpen } from '@9z/ui-shared/sidebar-cookie'
import type { Context } from '@deepseek-ai/cordis'
import type { ControlShellProps } from '../views/control-shell.js'

function errorPage<Status extends number>(
  ctx: Context,
  status: Status,
  signal: AbortSignal,
  shell?: ControlShellProps,
) {
  const { target, render } = ctx.controlShell.pageError
  return {
    status,
    target,
    openStream() {
      return render({
        target,
        identifierPrefix: '0',
        input: { status, brand: ctx.siteBrand.current, shell },
        context: null,
        signal,
      })
    },
  }
}
export const adminPageError: PageErrorRenderer =
  ctx =>
  ({ status, cause }, { signal }) => {
    if (status >= 500 && cause !== undefined) ctx.logger.error(cause)
    return errorPage(ctx, status, signal)
  }

// Only called after verifying that this account may enter the control shell.
export async function controlForbidden(ctx: Context, { data, signal }: PageCall) {
  if (data.method === 'HEAD') return errorPage(ctx, 403, signal)
  const cookie = joinCookieHeaders(data.headers.cookie)
  const account = await getUserAccount(ctx.micro, cookie, { signal })
  if (!account) return errorPage(ctx, 403, signal)
  const [navigation, frontNavigation] = await Promise.all([
    ctx.models.adminNavigation.list(null, { caller: null, signal }),
    optionalFrontNavigation(ctx.micro, { signal }),
  ])
  return errorPage(ctx, 403, signal, {
    account,
    navigation,
    frontNavigation,
    sidebarOpen: readSidebarOpen(cookie),
    activePath: data.requestTarget.split('?')[0],
    siteName: ctx.siteBrand.current.name,
  })
}
