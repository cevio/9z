import { setTimeout as delay } from 'node:timers/promises'
import type { Context } from '@deepseek-ai/cordis'
import { isDeepStrictEqual } from 'node:util'
import { RpcMode, RpcError } from '@ainess/rpc'
import { encodeJson, decodeJson, type ViewTarget } from '@9z/gateway-shared'
import type { MicroControllerModule } from '@ainess/micro/controllers'
import type { RscRenderer } from '@ainess/rsc'
import { createRscRpcMethod } from '@ainess/rsc/micro'
import type { HomeBlockContent } from './home-layout.js'
import {
  homeBlockInput,
  homePreviewRequest,
  listFrontNavigation,
  registerFrontNavigation,
  type FrontNavigation,
  type FrontNavigationEntry,
} from './index.js'

export async function reconcileHome(
  micro: Parameters<typeof listFrontNavigation>[0],
  target: ViewTarget,
  collect: () => FrontNavigationEntry[] | Promise<FrontNavigationEntry[]>,
  builds: () => Promise<ReadonlySet<string>>,
  signal: AbortSignal,
) {
  const namespace = target.moduleId
  const read = async () => (await listFrontNavigation(micro, { signal })).find(row => row.namespace === namespace)
  const current = await read()
  const entries = await collect()
  const matches = (snapshot?: FrontNavigation) => isDeepStrictEqual(snapshot?.entries, entries)
  if (matches(current)) return true
  // A mixed fleet cannot tell us which deployment is intended. Wait until the live builds agree.
  const live = await builds()
  if (live.size !== 1 || !live.has(target.buildId)) return false
  const revision = (current?.revision ?? 0) + 1
  try {
    await registerFrontNavigation(micro, { namespace, revision, entries }, { signal })
    return true
  } catch (error) {
    if (!(error instanceof RpcError) || !['INVALID_ARGUMENT', 'DEADLINE_EXCEEDED'].includes(error.code)) throw error
    const saved = await read()
    if (matches(saved)) return true
    if (error.code === 'INVALID_ARGUMENT' && (!saved || saved.revision < revision)) throw error
    return false
  }
}

function unavailable(error: unknown): error is RpcError {
  return error instanceof RpcError && ['UNAVAILABLE', 'DEADLINE_EXCEEDED'].includes(error.code)
}

export function createPublication(attempt: () => Promise<boolean> | Promise<void>, signal: AbortSignal) {
  let pending: Promise<void> | undefined
  let dirty = false
  async function run() {
    let retry = 1000
    try {
      while (!signal.aborted) {
        dirty = false
        try {
          if ((await attempt()) !== false) {
            if (!dirty) return
            retry = 1000
            continue
          }
        } catch (error) {
          if (!unavailable(error)) throw error
        }
        await delay(retry, undefined, { signal })
        retry = Math.min(retry * 2, 10000)
      }
    } catch (error) {
      if (!signal.aborted) throw error
    } finally {
      pending = undefined
    }
  }
  return () => {
    dirty = true
    pending ??= Promise.resolve().then(run)
    return pending
  }
}

export function maintainNavigation(ctx: Context, attempt: (signal: AbortSignal) => Promise<boolean> | Promise<void>) {
  const lifetime = new AbortController()
  const refresh = createPublication(() => attempt(lifetime.signal), lifetime.signal)
  let job: Promise<void>
  function update() {
    job = refresh().catch(error => ctx.logger.error(error))
  }
  ctx.effect(() => {
    update()
    return async () => {
      lifetime.abort()
      await job
    }
  })
  return update
}

type HomeEntry = RscRenderer & { target: ViewTarget }

export function homeControllers(
  entry: (ctx: Context) => HomeEntry,
  load: (ctx: Context, id: string, signal?: AbortSignal) => Promise<HomeBlockContent | null>,
) {
  function check(block: HomeEntry, target: ViewTarget) {
    const expected = block.target
    if (
      target.moduleId !== expected.moduleId ||
      target.buildId !== expected.buildId ||
      target.entryId !== expected.entryId
    )
      throw new RpcError('NOT_FOUND', 'Unknown homepage target')
  }
  const render: MicroControllerModule = ctx =>
    createRscRpcMethod({
      async render({ target, input, identifierPrefix, signal }) {
        const block = entry(ctx)
        check(block, target)
        const parsed = homeBlockInput.safeParse(input)
        if (!parsed.success) throw new RpcError('INVALID_ARGUMENT', 'Expected a homepage block id')
        // The HTTP host may have started streaming the other slots already.
        const content = await load(ctx, parsed.data.id, signal).catch(error => {
          signal?.throwIfAborted()
          if (!unavailable(error)) throw error
          ctx.logger.warn('Homepage block dependency unavailable', target.moduleId, error.code)
          return null
        })
        return block.render({ target, input: content, context: null, identifierPrefix, signal })
      },
    })
  const preview: MicroControllerModule = ctx => ({
    mode: RpcMode.Unary,
    async handle({ data, signal }) {
      let request: ReturnType<typeof homePreviewRequest.parse>
      try {
        request = homePreviewRequest.parse(decodeJson(data))
      } catch (cause) {
        throw new RpcError('INVALID_ARGUMENT', 'Invalid preview request', { cause })
      }
      check(entry(ctx), request.target)
      const content = await load(ctx, request.id, signal)
      if (!content) throw new RpcError('NOT_FOUND', 'Unknown homepage block')
      return encodeJson(content.data)
    },
  })
  return { render, preview }
}
