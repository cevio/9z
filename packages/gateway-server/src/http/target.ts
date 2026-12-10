import { namespaceSchema, type FieldValues } from '@9z/gateway-shared'
import { GatewayHttpError } from './http-error.js'

export const apiPrefix = '/-/api/'
export const uploadPrefix = '/-/upload/'
export const ingressPrefix = '/-/'
export const alternateViewPrefix = '/~/'

const invalidRpcSegment = /[\\:*?#{}()[\].]/u

export function serviceRouteMethod(path: string): string {
  // Dots are RPC separators. The ~ directory is reserved for internal methods in service Controllers.
  const segments = path.split('/')
  if (
    segments[0] === '~' ||
    Buffer.byteLength(path) > 255 ||
    segments.some(part => !part || invalidRpcSegment.test(part))
  ) {
    throw new GatewayHttpError(404, 'No matching service route')
  }
  return segments.join('.')
}

export function splitServiceRoute(
  requestTarget: string,
  prefix: string,
  matchedNamespace: string | undefined,
): { namespace: string; path: string; rawQuery: FieldValues } | undefined {
  if (!requestTarget.startsWith(prefix)) return
  const separator = requestTarget.indexOf('?')
  const beforeQuery = separator < 0 ? requestTarget : requestTarget.slice(0, separator)
  const serviceTarget = beforeQuery.slice(prefix.length)
  const firstSlash = serviceTarget.indexOf('/')
  const rawNamespace = firstSlash < 0 ? serviceTarget : serviceTarget.slice(0, firstSlash)
  if (matchedNamespace !== rawNamespace || !namespaceSchema.safeParse(matchedNamespace).success) {
    throw new GatewayHttpError(400, 'Invalid service namespace')
  }

  const rawQuery: FieldValues = Object.create(null)
  if (separator >= 0) {
    for (const [key, value] of new URLSearchParams(requestTarget.slice(separator))) {
      rawQuery[key] ??= []
      rawQuery[key].push(value)
    }
  }
  const path = firstSlash < 0 ? '' : serviceTarget.slice(firstSlash + 1)
  return { namespace: matchedNamespace, path, rawQuery }
}
