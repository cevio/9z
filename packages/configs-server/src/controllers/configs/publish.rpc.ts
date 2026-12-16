import { isDeepStrictEqual } from 'node:util'
import { describeMethod, type ConfigDefinition } from '@9z/configs-shared'
import { decodeJson, encodeJson, readRpcReplicas } from '@9z/gateway-shared'
import type { MicroControllerModule } from '@ainess/micro/controllers'
import { RpcMode, RpcError } from '@ainess/rpc'
import { waitForSignal } from '@ainess/runtime/abort'
import type {} from '../../models/config-directory.model.js'

const publish: MicroControllerModule = ctx => ({
  mode: RpcMode.Unary,
  async handle({ data, signal }) {
    const operation = ctx.models.configDirectory.register
    let definition: ConfigDefinition
    try {
      definition = operation.inputSchema.parse(decodeJson(data))
    } catch (cause) {
      throw new RpcError('INVALID_ARGUMENT', 'Invalid configuration definition', { cause })
    }
    const { namespace, key } = definition
    const timeout = AbortSignal.timeout(3000)
    const deadline = AbortSignal.any([signal, timeout])
    let matches: boolean[]
    try {
      const addresses = await waitForSignal(ctx.registryClient.discovery.list({ service: namespace }), deadline)
      if (!addresses.length) throw new RpcError('UNAVAILABLE', 'No registered provider')
      const request = encodeJson({ namespace, key })
      matches = await readRpcReplicas(addresses, deadline, async (peer, signal) => {
        try {
          const current = decodeJson(await peer.request(describeMethod, request, { signal }))
          return isDeepStrictEqual(current, definition)
        } catch (error) {
          if (error instanceof RpcError && error.code === 'NOT_FOUND') return false
          throw error
        }
      })
    } catch (error) {
      if (timeout.aborted) throw new RpcError('DEADLINE_EXCEEDED', 'Configuration provider timeout')
      throw error
    }
    if (!matches.includes(true)) throw new RpcError('INVALID_ARGUMENT', 'Provider definition mismatch')
    if (matches.includes(false)) throw new RpcError('UNAVAILABLE', 'Provider replicas disagree')
    if (!(await operation(definition, { caller: null, signal })))
      throw new RpcError('INVALID_ARGUMENT', 'Conflicting or incompatible definition')
    return new Uint8Array()
  },
})
export default publish
