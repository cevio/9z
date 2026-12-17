import { isDeepStrictEqual } from 'node:util'
import { adminNavigationSchema, listAdminNavigation, registerAdminNavigation } from '@9z/admin-shared'
import type { listFrontNavigation } from '@9z/home-shared'
import { maintainNavigation, reconcileHome as publishBlocks } from '@9z/home-shared/publisher'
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

export function reconcileHome(
  micro: NavigationClient,
  target: ViewTarget,
  builds: () => Promise<ReadonlySet<string>>,
  signal: AbortSignal,
) {
  return publishBlocks(
    micro,
    target,
    () => [
      { id: blogHome, title: blogTitle, path: blogHome, order: 100 },
      { id: latestPostsEntry, title: latestPostsTitle, rsc: target },
    ],
    builds,
    signal,
  )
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
    const { micro } = ctx
    const { target } = ctx.blogView.latestPosts
    maintainNavigation(ctx, signal =>
      reconcileHome(micro, target, () => listRscBuilds(ctx.registryClient.discovery, blog, signal), signal),
    )
    maintainNavigation(ctx, signal => publishAdmin(micro, signal))
  },
}
