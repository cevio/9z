import { decodeJson, readRpcReplicas } from '@9z/gateway-shared'
import { catalogFor, commonCatalog, groupScopes, scopeMethod, type ScopeCatalog } from '@9z/user-center-shared/scopes'
import { defineService, type InferService } from '@ainess/framework'
import type {} from '@ainess/registry-client'
import { RpcError } from '@ainess/rpc'
import type {} from '@ainess/ioredis'
import { waitForSignal } from '@ainess/runtime/abort'

const key = '9z:user-center:scope-catalog'
const remember = `
local old=redis.call('HGET',KEYS[1],ARGV[1])
if old and cjson.decode(old).revision >= tonumber(ARGV[2]) then return old end
redis.call('HSET',KEYS[1],ARGV[1],ARGV[3])
return ARGV[3]`
const directory = defineService('scopeDirectory', {
  inject: ['registryClient', 'ioredis'],
  setup({ registryClient, ioredis }) {
    async function verify(service: string, signal?: AbortSignal, proposal?: ScopeCatalog) {
      signal?.throwIfAborted()
      const lifetime = AbortSignal.timeout(3000)
      const deadline = signal ? AbortSignal.any([signal, lifetime]) : lifetime
      const schema = catalogFor(service)
      let live: ScopeCatalog[]
      try {
        const addresses = await waitForSignal(registryClient.discovery.list({ service }), deadline)
        live = await readRpcReplicas(addresses, deadline, async (peer, signal) =>
          schema.parse(decodeJson(await peer.request(scopeMethod, { signal }))),
        )
      } catch (cause) {
        signal?.throwIfAborted()
        if (lifetime.aborted) throw new RpcError('DEADLINE_EXCEEDED', 'Catalog lookup timed out', { cause })
        throw cause
      }
      if (!live.length) return null
      const newest = live.reduce((a, b) => (a.revision > b.revision ? a : b))
      if (proposal && !live.some(snapshot => JSON.stringify(snapshot) === JSON.stringify(proposal)))
        throw new RpcError('INVALID_ARGUMENT', 'Catalog does not match registered provider')
      commonCatalog(live, newest)
      signal?.throwIfAborted()
      const saved = (await ioredis.eval(remember, 1, key, service, newest.revision, JSON.stringify(newest))) as string
      const active = commonCatalog(live, schema.parse(JSON.parse(saved)))
      if (proposal && (!active || active.revision !== proposal.revision))
        throw new RpcError('INVALID_ARGUMENT', 'Stale catalog')
      return active
    }
    return {
      async publish(snapshot: ScopeCatalog, signal: AbortSignal) {
        if (!(await verify(snapshot.namespace, signal, snapshot)))
          throw new RpcError('UNAVAILABLE', 'Catalog provider offline')
      },
      async list(candidates?: string[], signal?: AbortSignal) {
        const services = candidates
          ? [...groupScopes(candidates).keys()]
          : ((await ioredis.eval("return redis.call('HKEYS',KEYS[1])", 1, key)) as string[])
        const results = await Promise.all(services.sort().map(service => verify(service, signal)))
        return results.filter((catalog): catalog is ScopeCatalog => !!catalog && catalog.permissions.length > 0)
      },
    }
  },
})
declare module '@deepseek-ai/cordis' {
  interface Context {
    readonly scopeDirectory: InferService<typeof directory>
  }
}
export default directory
