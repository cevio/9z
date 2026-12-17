import { isDeepStrictEqual } from 'node:util'
import { setTimeout as delay } from 'node:timers/promises'
import { adminNavigationSchema, listAdminNavigation, registerAdminNavigation } from '@9z/admin-shared'
import { type FrontNavigation, listFrontNavigation, registerFrontNavigation } from '@9z/home-shared'
import { RpcError } from '@ainess/rpc'
import type { Context } from '@deepseek-ai/cordis'
import {
  blog,
  blogHome,
  blogTitle,
  latestPostsTitle,
  managePath,
  resources,
  type Resource,
} from '../protocol/routes.js'
import type { ViewTarget } from '@9z/gateway-shared'
import { listRscBuilds } from '@9z/rsc-shared/resolver'
import { latestPostsEntry } from '../views/rsc-publication.js'

const admin = adminNavigationSchema.parse({
  namespace: blog,
  revision: 3,
  entries: [
    {
      id: blog,
      title: blogTitle,
      icon: 'notebook-pen',
      order: 100,
      children: (Object.keys(resources) as Resource[]).map((id, i) => ({
        id,
        title: resources[id],
        path: managePath(id),
        order: (i + 1) * 10,
      })),
    },
  ],
})

type NavigationClient = Parameters<typeof listFrontNavigation>[0]

function temporary(error: unknown) {
  return error instanceof RpcError && ['UNAVAILABLE', 'DEADLINE_EXCEEDED'].includes(error.code)
}

async function publish(attempt: () => Promise<boolean>, signal: AbortSignal) {
  let retry = 1000
  while (!signal.aborted) {
    try {
      if (await attempt()) return
    } catch (error) {
      if (!temporary(error)) throw error
    }
    await delay(retry, undefined, { signal })
    retry = Math.min(retry * 2, 10000)
  }
}

export async function reconcileHome(
  micro: NavigationClient,
  target: ViewTarget,
  builds: () => Promise<ReadonlySet<string>>,
  signal: AbortSignal,
) {
  const read = async () => (await listFrontNavigation(micro, { signal })).find(row => row.namespace === blog)
  const current = await read()
  const entries: FrontNavigation['entries'] = [
    { id: blogHome, title: blogTitle, path: blogHome, order: 100 },
    { id: latestPostsEntry, title: latestPostsTitle, rsc: target },
  ]
  const matches = (snapshot?: FrontNavigation) => isDeepStrictEqual(snapshot?.entries, entries)
  if (matches(current)) return true
  // A mixed fleet cannot tell us which deployment is intended. Wait until the live builds agree.
  const live = await builds()
  if (live.size !== 1 || !live.has(target.buildId)) return false
  const revision = (current?.revision ?? 0) + 1
  try {
    await registerFrontNavigation(micro, { namespace: blog, revision, entries }, { signal })
    return true
  } catch (error) {
    if (!(error instanceof RpcError) || !['INVALID_ARGUMENT', 'DEADLINE_EXCEEDED'].includes(error.code)) throw error
    const saved = await read()
    if (matches(saved)) return true
    if (error.code === 'INVALID_ARGUMENT' && (!saved || saved.revision < revision)) throw error
    return false
  }
}

async function publishAdmin(micro: NavigationClient, signal: AbortSignal) {
  try {
    await registerAdminNavigation(micro, admin, { signal })
  } catch (error) {
    if (!(error instanceof RpcError) || error.code !== 'DEADLINE_EXCEEDED') throw error
    const current = (await listAdminNavigation(micro, { signal })).find(row => row.namespace === blog)
    if (!current || current.revision < admin.revision) return false
    if (!isDeepStrictEqual(current, admin)) throw new Error('Conflicting Blog navigation revision')
  }
  return true
}

export const publishNavigation = {
  name: 'publish-blog-navigation',
  inject: ['micro', 'blogView', 'registryClient'],
  apply(ctx: Context) {
    ctx.effect(() => {
      const lifetime = new AbortController()
      const { signal } = lifetime
      const { micro } = ctx
      const { target } = ctx.blogView.latestPosts
      const builds = () => listRscBuilds(ctx.registryClient.discovery, blog, signal)
      const pending = [
        publish(() => reconcileHome(micro, target, builds, signal), signal),
        publish(() => publishAdmin(micro, signal), signal),
      ].map(job =>
        job.catch(error => {
          if (!signal.aborted) ctx.logger.error(error)
        }),
      )
      return async () => {
        lifetime.abort()
        await Promise.all(pending)
      }
    })
  },
}
