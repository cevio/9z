import type { Context } from '@deepseek-ai/cordis'
import type {} from '../models/front-navigation.model.js'

export default function homepage(ctx: Context) {
  return async ({ signal }: { signal?: AbortSignal }) => {
    const navigation = await ctx.models.frontNavigation.list(null, { caller: null, signal })
    const entries = navigation.flatMap(({ namespace, entries }) => entries.map(entry => ({ namespace, ...entry })))
    entries.sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
    const links = entries.flatMap(({ namespace, path, title }) => {
      if (
        namespace === '-' ||
        namespace === '~' ||
        path === undefined ||
        !path.replace(/^\//u, '').split(/[?#]/u, 1)[0]
      ) {
        return []
      }
      return [{ href: `/${namespace}${path.startsWith('/') ? '' : '/'}${path}`, title }]
    })
    const fragments = await Promise.all(
      entries.flatMap(({ namespace, rsc }) =>
        rsc
          ? [
              ctx.gatewayView
                .supports(rsc, namespace, signal)
                .then(supported => (supported ? { target: rsc } : undefined)),
            ]
          : [],
      ),
    )
    const title = '个人网站'
    const page = ctx.gatewayView.prepareHome({ title, links })
    return {
      ...page,
      status: 200 as const,
      title,
      lang: 'zh-CN',
      fragments: fragments.filter(slot => slot !== undefined),
    }
  }
}
