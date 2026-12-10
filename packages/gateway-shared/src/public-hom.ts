import type { MicroClient } from '@ainess/micro'
import { loadMicroControllers, type MicroControllerDirectoryOptions } from '@ainess/micro/controllers'
import { type RpcMethod, RpcError, RpcMode } from '@ainess/rpc'
import type { Context } from '@deepseek-ai/cordis'
import { z } from 'zod'
import { decodeGatewayRequest, decodeJson, encodeJson, type GatewayRequest } from './protocol.js'

type UnaryMethod = Extract<RpcMethod, { mode: RpcMode.Unary }>
type UnaryController = (ctx: Context) => Omit<UnaryMethod, 'name'>
type GatewayRequestKind = GatewayRequest['kind']
type DecodedCall<Kind extends GatewayRequestKind> = Omit<Parameters<UnaryMethod['handle']>[0], 'data'> & {
  data: Extract<GatewayRequest, { kind: Kind }>
}
type PublicController<Kind extends GatewayRequestKind> = (ctx: Context) => {
  mode: RpcMode.Unary
  handle(call: DecodedCall<Kind>): ReturnType<UnaryMethod['handle']>
}
type Micro = Pick<MicroClient, 'request'>
type RequestOptions = Parameters<MicroClient['request']>[3]
const publicHandlers = new WeakSet<UnaryMethod['handle']>()
const publicMethodList = z.array(z.string().min(1))
const invalidRpcSegment = /[\\:*?#{}()[\].]/u

export const publicHOMMethodsOperation = '~.hom.list'

export function publicHOMMethodName(path: string): string | undefined {
  const segments = path.split('/')
  if (
    segments[0] === '~' ||
    Buffer.byteLength(path) > 255 ||
    segments.some(part => !part || invalidRpcSegment.test(part))
  ) {
    return
  }
  return segments.join('.')
}

export function definePublicHOMController<Kind extends GatewayRequestKind = GatewayRequestKind>(
  create: PublicController<Kind>,
  kind?: Kind,
): UnaryController {
  return ctx => {
    const controller = create(ctx)
    const handle: UnaryMethod['handle'] = call => {
      call.signal.throwIfAborted()
      let data: GatewayRequest
      try {
        data = decodeGatewayRequest(call.data)
      } catch (cause) {
        throw new RpcError('INVALID_ARGUMENT', 'Invalid Gateway request', { cause })
      }
      if (kind !== undefined && data.kind !== kind) throw new RpcError('NOT_FOUND', 'Unsupported Gateway request kind')
      return controller.handle({ ...call, data: data as DecodedCall<Kind>['data'] })
    }
    publicHandlers.add(handle)
    return { mode: controller.mode, handle }
  }
}

function isGatewayRequest(data: Uint8Array) {
  try {
    decodeGatewayRequest(data)
    return true
  } catch {
    return false
  }
}

export function publicHOMControllers({ inject, ...options }: MicroControllerDirectoryOptions) {
  return {
    name: 'public-hom-controllers',
    inject,
    async apply(ctx: Context) {
      const methods = await loadMicroControllers(ctx, options)
      const published: string[] = []
      const guarded = methods.map(method => {
        if (method.mode !== RpcMode.Unary) return method
        if (publicHandlers.has(method.handle)) {
          published.push(method.name)
          return method
        }
        const handle: UnaryMethod['handle'] = call => {
          // A second Micro call may reach another instance while a service is being replaced.
          if (isGatewayRequest(call.data)) throw new RpcError('NOT_FOUND', 'RPC method is internal')
          return method.handle(call)
        }
        return { ...method, handle }
      })
      const catalogue = encodeJson(published.sort())
      ctx.provide('microControllers', [
        ...guarded,
        {
          name: publicHOMMethodsOperation,
          mode: RpcMode.Unary,
          handle({ data }) {
            if (data.byteLength !== 0) throw new RpcError('INVALID_ARGUMENT', 'Public HOM catalogue takes no input')
            return catalogue
          },
        },
      ] satisfies readonly RpcMethod[])
    },
  }
}

export async function listPublicHOMMethods(
  micro: Micro,
  namespace: string,
  options?: RequestOptions,
): Promise<string[]> {
  const reply = await micro.request(namespace, publicHOMMethodsOperation, undefined, options)
  try {
    return publicMethodList.parse(decodeJson(reply))
  } catch (cause) {
    throw new RpcError('INTERNAL', 'Invalid public HOM catalogue', { cause })
  }
}

export async function findPublicHOMRpc(
  micro: Micro,
  { namespace, operation }: { namespace: string; operation: string },
  options?: RequestOptions,
) {
  const published = await listPublicHOMMethods(micro, namespace, options)
  if (!published.includes(operation)) return
  return async <Result>(payload: Uint8Array, decode: (data: Uint8Array) => Result): Promise<Result> => {
    const response = await micro.request(namespace, operation, payload, options)
    try {
      return decode(response)
    } catch (cause) {
      throw new RpcError('INTERNAL', 'Invalid target response', { cause })
    }
  }
}
