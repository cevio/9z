import type { ViewSlot } from '@9z/gateway-shared'
import { resolveHome, type HomeContent } from '@9z/home-shared'
import type { Context } from '@deepseek-ai/cordis'

export default function homepage(ctx: Context) {
  return async ({ signal }: { signal?: AbortSignal }) => {
    const { title, footer, links, blocks } = await resolveHome(ctx.micro, { signal })
    const page = ctx.gatewayView.prepareHome({ title, links })
    const resolved = await Promise.all(
      blocks.map(async block => {
        if (block.kind !== 'rsc') return block
        if (await ctx.gatewayView.supports(block.target, block.namespace, signal)) return { target: block.target }
      }),
    )

    // One local render per uninterrupted run of native content. RSC slots stay independently refreshable.
    const fragments: ViewSlot[] = []
    let local: HomeContent[] = []
    function flush() {
      if (!local.length) return
      fragments.push({ target: page.target, input: { blocks: local } })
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
    fragments.push({ target: page.target, input: { footer } })
    return { ...page, status: 200 as const, title, lang: 'zh-CN', fragments }
  }
}
