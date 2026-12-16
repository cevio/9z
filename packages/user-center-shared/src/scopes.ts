import { buffer } from 'node:stream/consumers'
import { decodeJson, encodeJson } from '@9z/gateway-shared/protocol'
import type { MicroClient } from '@ainess/micro'
import { userCenter } from './routes.js'
import { userLookupSchema } from './users.js'
import { z } from 'zod'

export const scopeId = z.string().regex(/^[a-z][a-z0-9-]*(:[a-z0-9][a-z0-9-]*)+$/)
export const scopeList = z.array(scopeId).refine(values => new Set(values).size === values.length)
export function scopeNamespace(scope: string) {
  return scope.split(':', 1)[0]
}

export function groupScopes(scopes: readonly string[]) {
  const groups = new Map<string, string[]>()
  for (const scope of scopes) {
    const namespace = scopeNamespace(scope)
    const group = groups.get(namespace)
    if (group) group.push(scope)
    else groups.set(namespace, [scope])
  }
  return groups
}

const label = z.string().trim().min(1)
const permission = z.strictObject({
  scope: scopeId,
  title: label,
  description: label,
  delegable: z.boolean(),
  risk: z.enum(['normal', 'high']),
})
export const scopeCatalog = z
  .strictObject({
    namespace: z.string().regex(/^[a-z][a-z0-9-]*$/),
    title: label,
    revision: z.int().positive(),
    permissions: z.array(permission),
  })
  .refine(
    ({ namespace, permissions }) =>
      permissions.every(item => scopeNamespace(item.scope) === namespace) &&
      new Set(permissions.map(item => item.scope)).size === permissions.length,
  )
export type ScopeCatalog = z.infer<typeof scopeCatalog>

export function catalogFor(service: string) {
  return scopeCatalog.refine(catalog => catalog.namespace === service)
}

// The authoritative revision survives a temporary disappearance of all replicas.
export function commonCatalog(live: ScopeCatalog[], latest: ScopeCatalog): ScopeCatalog | null {
  const revisions = new Map<number, string>()
  for (const item of [latest, ...live]) {
    const content = JSON.stringify(item)
    if (
      item.namespace !== latest.namespace ||
      (revisions.has(item.revision) && revisions.get(item.revision) !== content)
    ) {
      throw new Error('Conflicting permission catalog')
    }
    revisions.set(item.revision, content)
  }
  if (!live.some(item => item.revision === latest.revision)) return null
  const definitions = live.map(item => new Map(item.permissions.map(p => [p.scope, JSON.stringify(p)])))
  return {
    ...latest,
    permissions: latest.permissions.filter(p => definitions.every(map => map.get(p.scope) === JSON.stringify(p))),
  }
}

export const scopeQuery = userLookupSchema.extend({ candidates: scopeList.optional() })
export const scopeMethod = 'scopes.catalog'
export const publishMethod = 'scopes.publish'
export const permissionsMethod = 'users.permissions'
export const consentMethod = 'users.consent'
export const consentAccount = z.strictObject({ email: z.string(), groups: z.array(scopeCatalog) }).nullable()
export async function getConsentAccount(
  client: Pick<MicroClient, 'stream'>,
  userId: string,
  candidates?: string[],
  options?: Parameters<MicroClient['stream']>[3],
) {
  const reply = client.stream(userCenter, consentMethod, encodeJson({ userId, candidates }), options)
  return consentAccount.parse(decodeJson(await buffer(reply)))
}
export async function getUserScopes(
  client: Pick<MicroClient, 'stream'>,
  userId: string,
  candidates?: string[],
  options?: Parameters<MicroClient['stream']>[3],
) {
  const reply = client.stream(userCenter, permissionsMethod, encodeJson({ userId, candidates }), options)
  return z
    .array(scopeCatalog)
    .nullable()
    .parse(decodeJson(await buffer(reply)))
}
export async function submitScopes(
  client: Pick<MicroClient, 'request'>,
  catalog: ScopeCatalog,
  options?: Parameters<MicroClient['request']>[3],
) {
  await client.request(userCenter, publishMethod, encodeJson(scopeCatalog.parse(catalog)), options)
}
