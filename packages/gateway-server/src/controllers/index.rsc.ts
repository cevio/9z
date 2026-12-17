import { introduction } from '@9z/home-shared/site'
import type { ViewSlot } from '@9z/gateway-shared'
import { resolveHome, resolveHomeAccount, type HomeLocalBlock } from '@9z/home-shared'
import type { Context } from '@deepseek-ai/cordis'

export default function homepage(ctx: Context) {
  return async ({ cookie, signal }: { cookie: string; signal?: AbortSignal }) => {
    const [{ site, links, blocks }, account] = await Promise.all([
      resolveHome(ctx.micro, { signal }),
      resolveHomeAccount(ctx.micro, cookie, { signal }),
    ])
    const page = ctx.gatewayView.prepareHome({ site, links, account })
    const info = blocks.some(block => block.kind === 'site-intro') ? introduction(site) : undefined
    const resolved = await Promise.all(
      blocks.map(async block => {
        if (block.kind === 'site-intro' && !info) return
        if (block.kind !== 'rsc') return block
        if (await ctx.gatewayView.supports(block.target, block.namespace, signal))
          return { target: block.target, input: { id: block.id } }
      }),
    )

    // One local render per uninterrupted run of native content. RSC slots stay independently refreshable.
    const fragments: ViewSlot[] = []
    let local: HomeLocalBlock[] = []
    function flush() {
      if (!local.length) return
      fragments.push({
        target: page.target,
        input: {
          blocks: local,
          first: fragments.length === 0,
          ...(local.some(block => block.kind === 'site-intro') ? { info } : {}),
        },
      })
      local = []
    }
    for (const item of resolved) {
      if (!item) continue
      if ('target' in item) {
        flush()
        fragments.push(item)
      } else local.push(item)
    }
    flush()
    // The last slot includes the return link even when the editor clears the footer text.
    fragments.push({ target: page.target, input: { footer: site, contact: !info } })
    return { ...page, status: 200 as const, title: site.title || site.name, lang: 'zh-CN', fragments }
  }
}
