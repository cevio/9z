import { siteInfoSchema } from './site.js'
import { authCenter, authLogoutOperation, authStartLocation, AuthorizationScene } from '@9z/auth-center-shared/scene'
import { decodeJson, encodeJson, namespaceSchema, viewTargetSchema, gatewayService } from '@9z/gateway-shared'
import { gatewayHomPath } from '@9z/gateway-shared/paths'
import { userCenterPagePath } from '@9z/user-center-shared'
import { getUserAccount, type UserAccount } from '@9z/user-center-shared/users'
import { type RpcCallOptions, RpcError } from '@ainess/rpc'
import { z } from 'zod'
import {
  contributionKey,
  type HomeLayout,
  homeLayoutSchema,
  homeLocalBlockSchema,
  homePreviewSchema,
  homeSaveResultSchema,
} from './home-layout.js'
export {
  contributionKey,
  homeLayoutSchema,
  type HomeBlock,
  type HomeContent,
  type HomeLocalBlock,
  type HomeContribution,
  type HomeLayout,
  type HomeSaveResult,
} from './home-layout.js'

export const homeService = 'home'
export const homePreviewMethod = 'navigation.home.preview'
export const homeBlockInput = z.strictObject({ id: z.string().min(1) })
export const homePreviewRequest = homeBlockInput.extend({ target: viewTargetSchema })
export const homeResolveMethod = 'navigation.home.resolve'
export const frontNavigationPublishMethod = 'navigation.home.publish'
export const frontNavigationListMethod = 'navigation.home.list'
export const homeLayoutReadMethod = 'navigation.home.layout'
export const homeLayoutSaveMethod = 'navigation.home.save'

function isRelativePath(path: string): boolean {
  // biome-ignore lint/suspicious/noControlCharactersInRegex: Reject ASCII controls and whitespace in URL paths.
  if (/^(?:\/\/|[A-Za-z][A-Za-z0-9+.-]*:)|[\\\u0000-\u0020\u007f]/u.test(path)) return false
  const [pathname] = path.split(/[?#]/u, 1)
  return !pathname.split('/').some(part => /^\.{1,2}$/u.test(part.replace(/%2e/giu, '.')))
}

const navigationEntry = z
  .strictObject({
    id: z.string().min(1),
    title: z.string().min(1),
    path: z.string().min(1).refine(isRelativePath, 'Expected a namespace-relative path').optional(),
    order: z.number().optional(),
    rsc: viewTargetSchema.optional(),
  })
  .refine(entry => entry.path !== undefined || entry.rsc !== undefined, 'Expected a path or an RSC target')

export const frontNavigationSchema = z.strictObject({
  namespace: namespaceSchema,
  revision: z.number().int().nonnegative(),
  entries: z.array(navigationEntry),
})
export type FrontNavigationEntry = z.infer<typeof navigationEntry>
export type FrontNavigation = z.infer<typeof frontNavigationSchema>
export function encodeFrontNavigation(value: FrontNavigation) {
  return encodeJson(frontNavigationSchema.parse(value))
}
export function decodeFrontNavigation(bytes: Uint8Array) {
  return frontNavigationSchema.parse(decodeJson(bytes))
}
const navigationListSchema = z.array(frontNavigationSchema)

type CallOptions = Pick<RpcCallOptions, 'signal' | 'timeoutMs'>
interface MicroRequest {
  request(service: string, method: string, data?: Uint8Array, options?: CallOptions): Promise<Uint8Array>
}

export async function getHomePreview(
  micro: MicroRequest,
  { namespace, id, rsc: target }: Pick<ReturnType<typeof homeContributions>[number], 'namespace' | 'id' | 'rsc'>,
  options?: CallOptions,
) {
  const reply = await micro.request(namespace, homePreviewMethod, encodeJson({ id, target }), options)
  return homePreviewSchema.parse(decodeJson(reply))
}

export async function registerFrontNavigation(
  micro: MicroRequest,
  contribution: FrontNavigation,
  options?: CallOptions,
): Promise<void> {
  await micro.request(homeService, frontNavigationPublishMethod, encodeFrontNavigation(contribution), options)
}

export async function listFrontNavigation(micro: MicroRequest, options?: CallOptions): Promise<FrontNavigation[]> {
  return navigationListSchema.parse(
    decodeJson(await micro.request(homeService, frontNavigationListMethod, undefined, options)),
  )
}

export async function optionalFrontNavigation(micro: MicroRequest, options?: CallOptions): Promise<FrontNavigation[]> {
  try {
    return await listFrontNavigation(micro, options)
  } catch (error) {
    options?.signal?.throwIfAborted()
    if (!(error instanceof RpcError)) throw error
    return []
  }
}

const homeEditorSchema = homeLayoutSchema.extend({ site: siteInfoSchema })
export async function getHomeLayout(micro: MicroRequest, options?: CallOptions) {
  return homeEditorSchema.parse(decodeJson(await micro.request(homeService, homeLayoutReadMethod, undefined, options)))
}

export async function saveHomeLayout(micro: MicroRequest, layout: HomeLayout, options?: CallOptions) {
  const reply = await micro.request(homeService, homeLayoutSaveMethod, encodeJson(layout), options)
  return homeSaveResultSchema.parse(decodeJson(reply))
}

function orderedEntries(navigation: readonly FrontNavigation[]) {
  return navigation
    .flatMap(({ namespace, entries }) => entries.map(entry => ({ namespace, ...entry })))
    .sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
}

export function homeLinks(navigation: readonly FrontNavigation[]) {
  return orderedEntries(navigation).flatMap(({ namespace, path, title, id }, position) => {
    if (
      namespace === '-' ||
      namespace === '~' ||
      path === undefined ||
      !path.replace(/^\//u, '').split(/[?#]/u, 1)[0]
    ) {
      return []
    }
    const href = `/${namespace}${path.startsWith('/') ? '' : '/'}${path}`
    return [{ key: JSON.stringify([namespace, id, position]), href, title }]
  })
}

export function homeContributions(navigation: readonly FrontNavigation[]) {
  const blocks = orderedEntries(navigation).flatMap(entry =>
    entry.rsc && entry.rsc.moduleId === entry.namespace && entry.namespace !== gatewayService
      ? [{ ...entry, rsc: entry.rsc }]
      : [],
  )
  // Only unambiguous references can survive an independent service upgrade.
  const counts = new Map<string, number>()
  for (const block of blocks) {
    const key = contributionKey(block)
    counts.set(key, (counts.get(key) ?? 0) + 1)
  }
  return blocks.filter(block => counts.get(contributionKey(block)) === 1)
}

export const homePageSchema = z.strictObject({
  site: siteInfoSchema,
  links: z.array(z.strictObject({ key: z.string(), title: z.string(), href: z.string() })),
  blocks: z.array(
    z.discriminatedUnion('kind', [
      ...homeLocalBlockSchema.options,
      homePreviewRequest.extend({ kind: z.literal('rsc'), namespace: namespaceSchema }),
    ]),
  ),
})
export type HomePageData = z.infer<typeof homePageSchema>

export async function resolveHome(micro: MicroRequest, options?: CallOptions) {
  const reply = await micro.request(homeService, homeResolveMethod, undefined, options)
  return homePageSchema.parse(decodeJson(reply))
}

export function homeMemberProfile({ nick_name, email, avatar_url }: UserAccount) {
  return {
    name: nick_name ?? email.split('@', 1)[0],
    email,
    avatarUrl: avatar_url,
    profileHref: userCenterPagePath('profile'),
  }
}

export function homeMemberAccount(account: UserAccount) {
  const query = new URLSearchParams({ scene: AuthorizationScene.Web })
  return {
    kind: 'member' as const,
    ...homeMemberProfile(account),
    logoutHref: `${gatewayHomPath(authCenter, authLogoutOperation)}?${query}`,
  }
}

export type HomeAccount =
  | { kind: 'guest'; loginHref: string }
  | ReturnType<typeof homeMemberAccount>
  | { kind: 'unavailable' }

// Keep per-request identity and actions out of Home's shared layout and navigation cache.
export async function resolveHomeAccount(
  micro: MicroRequest,
  cookie: string,
  options?: CallOptions,
): Promise<HomeAccount> {
  try {
    const account = cookie && (await getUserAccount(micro, cookie, options))
    if (!account) return { kind: 'guest', loginHref: authStartLocation(AuthorizationScene.Web) }
    return homeMemberAccount(account)
  } catch (error) {
    options?.signal?.throwIfAborted()
    if (!(error instanceof RpcError)) throw error
    return { kind: 'unavailable' }
  }
}
