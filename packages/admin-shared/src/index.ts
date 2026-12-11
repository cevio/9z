import { gatewayViewPath } from '@9z/gateway-shared/paths'
import { namespaceSchema } from '@9z/gateway-shared/protocol'
import type { MicroClient } from '@ainess/micro'
import { z } from 'zod'

export const adminNavigationService = 'control'
export const adminOverviewPath = 'overview'
export const adminNavigationPublishMethod = 'navigation.publish'
export const adminNavigationListMethod = 'navigation.list'

export function adminPagePath(namespace: string, path: string): string {
  return gatewayViewPath(adminNavigationService, `${namespace}/${path}`)
}

const identifier = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._~-]*$/u)
const label = z.string().trim().min(1)
const relativePath = z.string().refine(path => {
  // biome-ignore lint/suspicious/noControlCharactersInRegex: Reject ASCII controls and whitespace in URL paths.
  if (!path || path.startsWith('/') || /[\\?#\u0000-\u0020\u007f]/u.test(path)) return false
  return path.split('/').every(segment => {
    const dots = segment.replace(/%2e/giu, '.')
    return dots !== '.' && dots !== '..'
  })
}, 'Expected a service-relative URL path')

const entryFields = { id: identifier, title: label }
const order = z.number().int().optional()
const icon = z.string().optional()
const link = z.strictObject({
  ...entryFields,
  path: relativePath,
  order,
})
const folder = z.strictObject({
  ...entryFields,
  order,
  icon,
  children: z.tuple([link], link),
})
const entry = z.union([link.extend({ icon }), folder])

export const adminNavigationSchema = z
  .strictObject({
    namespace: namespaceSchema,
    revision: z.number().int().nonnegative(),
    entries: z.array(entry),
  })
  .refine(
    ({ entries }) => {
      const ids = entries.flatMap(item =>
        'children' in item ? [item.id, ...item.children.map(child => child.id)] : [item.id],
      )
      return new Set(ids).size === ids.length
    },
    { path: ['entries'], message: 'Expected unique navigation entry IDs' },
  )

export type AdminNavigation = z.infer<typeof adminNavigationSchema>
export type AdminNavigationEntry = z.infer<typeof entry>
export type AdminNavigationLink = z.infer<typeof link>

const encoder = new TextEncoder()
const decoder = new TextDecoder('utf-8', { fatal: true })
const list = z.array(adminNavigationSchema)

export function encodeAdminNavigation(snapshot: AdminNavigation): Uint8Array {
  return encoder.encode(JSON.stringify(snapshot))
}

export function decodeAdminNavigation(data: Uint8Array): AdminNavigation {
  return adminNavigationSchema.parse(JSON.parse(decoder.decode(data)))
}

export function encodeAdminNavigationList(snapshots: readonly AdminNavigation[]): Uint8Array {
  return encoder.encode(JSON.stringify(snapshots))
}

export function decodeAdminNavigationList(data: Uint8Array): AdminNavigation[] {
  return list.parse(JSON.parse(decoder.decode(data)))
}

type CallOptions = Parameters<MicroClient['request']>[3]

export async function registerAdminNavigation(
  micro: Pick<MicroClient, 'request'>,
  snapshot: AdminNavigation,
  options?: CallOptions,
): Promise<void> {
  await micro.request(adminNavigationService, adminNavigationPublishMethod, encodeAdminNavigation(snapshot), options)
}

export async function listAdminNavigation(
  micro: Pick<MicroClient, 'request'>,
  options?: CallOptions,
): Promise<AdminNavigation[]> {
  const response = await micro.request(adminNavigationService, adminNavigationListMethod, undefined, options)
  return decodeAdminNavigationList(response)
}
