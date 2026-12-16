import { configId } from '@9z/configs-shared'
import { configMessageFrames, decodeConfigWatchRequest, encodeConfigMessage } from '@ainess/config-center-shared'
import type { MicroControllerModule } from '@ainess/micro/controllers'
import { RpcMode, RpcError } from '@ainess/rpc'
import type {} from '../../services/config-changes.service.js'
import type {} from '../../models/config-directory.model.js'

const watch: MicroControllerModule = ctx => ({
  mode: RpcMode.ServerStream,
  async *handle({ data, signal }) {
    const { subscriptions } = decodeConfigWatchRequest(data)
    const [{ namespace, paths }] = subscriptions
    const key = paths[0][0]
    const snapshot = ctx.models.configDirectory.snapshot
    const input = snapshot.inputSchema.safeParse({ namespace, key, fields: paths.map(p => p[1]) })
    if (!input.success || subscriptions.length !== 1 || paths.some(p => p.length !== 2 || p[0] !== key))
      throw new RpcError('INVALID_ARGUMENT', 'Subscribe to fields of one configuration')
    for await (const refresh of ctx.configChanges.watch(configId(input.data), signal)) {
      const message = refresh ? await snapshot(input.data, { caller: null, signal }) : null
      if (message) yield* configMessageFrames(encodeConfigMessage(message))
      else yield encodeConfigMessage({ type: 'heartbeat' })
    }
  },
})
export default watch
