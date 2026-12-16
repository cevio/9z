import type { IncomingMessage } from 'node:http'
import { MIMEType } from 'node:util'
import type { FieldValues } from '@9z/gateway-shared'

const connectionHeaders = [
  'connection',
  'keep-alive',
  'proxy-connection',
  'proxy-authenticate',
  'proxy-authorization',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
  'content-length',
]

function connectionOptions(values: string[] = []) {
  return values.flatMap(value => value.split(',').map(name => name.trim().toLowerCase()))
}

export function ambiguousAuthorization({ authorization, connection }: IncomingMessage['headersDistinct']) {
  return (
    authorization !== undefined &&
    (authorization.length !== 1 || connectionOptions(connection).includes('authorization'))
  )
}

function filterHeaders(headers: FieldValues): FieldValues {
  const blocked = new Set([...connectionHeaders, ...connectionOptions(headers.connection)])
  for (const name of Object.keys(headers)) {
    if (blocked.has(name)) delete headers[name]
  }
  return headers
}

export function copyRequestHeaders(rawHeaders: string[]): FieldValues {
  const headers: FieldValues = Object.create(null)
  for (let index = 0; index < rawHeaders.length; index += 2) {
    const key = rawHeaders[index].toLowerCase()
    headers[key] ??= []
    headers[key].push(rawHeaders[index + 1])
  }
  return filterHeaders(headers)
}

function jsonContentType(values: string[] | undefined): string | undefined {
  if (values?.length !== 1) return

  let mediaType: MIMEType
  try {
    mediaType = new MIMEType(values[0])
  } catch {
    return
  }
  if (mediaType.type !== 'application' || (mediaType.subtype !== 'json' && !mediaType.subtype.endsWith('+json'))) return
  mediaType.params.set('charset', 'utf-8')
  return mediaType.toString()
}

export function copyResponseHeaders(source: FieldValues = {}, hasJsonBody: boolean): FieldValues {
  const headers: FieldValues = Object.create(null)
  for (const [key, values] of Object.entries(source)) {
    const name = key.toLowerCase()
    headers[name] ??= []
    headers[name].push(...values)
  }
  filterHeaders(headers)
  delete headers['content-encoding']
  if (hasJsonBody) {
    const contentType = jsonContentType(headers['content-type'])
    if (contentType === undefined) delete headers['content-type']
    else headers['content-type'] = [contentType]
  }
  return headers
}
