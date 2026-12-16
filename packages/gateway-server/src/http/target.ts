import { namespaceSchema, type FieldValues } from '@9z/gateway-shared'
import { splitRequestTarget } from '@9z/gateway-shared/paths'
import { GatewayHttpError } from './http-error.js'

export function splitServiceRoute(target: string, matchedNamespace: string | undefined) {
  const { path: serviceTarget, params } = splitRequestTarget(target)
  const firstSlash = serviceTarget.indexOf('/')
  const rawNamespace = firstSlash < 0 ? serviceTarget : serviceTarget.slice(0, firstSlash)
  if (matchedNamespace !== rawNamespace || !namespaceSchema.safeParse(matchedNamespace).success) {
    throw new GatewayHttpError(400, 'Invalid service namespace')
  }

  const rawQuery: FieldValues = Object.create(null)
  for (const [key, value] of params) {
    rawQuery[key] ??= []
    rawQuery[key].push(value)
  }
  const path = firstSlash < 0 ? '' : serviceTarget.slice(firstSlash + 1)
  return { namespace: matchedNamespace, path, rawQuery }
}
