import { namespaceSchema, type FieldValues } from '@9z/gateway-shared'
import { GatewayHttpError } from './http-error.js'

export function splitServiceRoute(target: string, matchedNamespace: string | undefined) {
  const separator = target.indexOf('?')
  const serviceTarget = separator < 0 ? target : target.slice(0, separator)
  const firstSlash = serviceTarget.indexOf('/')
  const rawNamespace = firstSlash < 0 ? serviceTarget : serviceTarget.slice(0, firstSlash)
  if (matchedNamespace !== rawNamespace || !namespaceSchema.safeParse(matchedNamespace).success) {
    throw new GatewayHttpError(400, 'Invalid service namespace')
  }

  const rawQuery: FieldValues = Object.create(null)
  if (separator >= 0) {
    for (const [key, value] of new URLSearchParams(target.slice(separator))) {
      rawQuery[key] ??= []
      rawQuery[key].push(value)
    }
  }
  const path = firstSlash < 0 ? '' : serviceTarget.slice(firstSlash + 1)
  return { namespace: matchedNamespace, path, rawQuery }
}
