import { join } from 'node:path'
import { readRpcReplicas } from '@9z/gateway-shared'
import { createMicroClient } from '@ainess/micro'
import { type RpcAddress, RpcError, RpcPeer } from '@ainess/rpc'
import { createMicroRscRenderer } from '@ainess/rsc/micro'
import { waitForSignal } from '@ainess/runtime/abort'
import {
  type ArtifactDescription,
  type BuildIdentity,
  buildIdentity,
  description,
  describeMethod,
  pullMethod,
} from './artifacts.js'
import { cacheBuild, readCachedBuild } from './cache.js'

type Discovery = { list(query: { service: string }): Promise<readonly RpcAddress[]> }

async function describeProvider(peer: RpcPeer, signal: AbortSignal) {
  const bytes = await peer.request(describeMethod, { signal, timeoutMs: 5000 })
  return description.parse(JSON.parse(Buffer.from(bytes).toString()))
}

async function withProvider<T>(
  address: RpcAddress,
  signal: AbortSignal,
  use: (peer: RpcPeer, meta: ArtifactDescription) => Promise<T>,
) {
  const dial = AbortSignal.any([signal, AbortSignal.timeout(5000)])
  const peer = await RpcPeer.connect(address, { signal: dial })
  try {
    return await use(peer, await describeProvider(peer, dial))
  } finally {
    await peer.close()
  }
}

// A deployment decision needs a complete snapshot. A failed probe is not evidence of removal.
export async function listRscBuilds(discovery: Discovery, moduleId: string, signal: AbortSignal) {
  const deadline = AbortSignal.any([signal, AbortSignal.timeout(5000)])
  try {
    const addresses = await waitForSignal(discovery.list({ service: moduleId }), deadline)
    const builds = await readRpcReplicas(addresses, deadline, async (peer, signal) => {
      const meta = await describeProvider(peer, signal)
      if (meta.moduleId !== moduleId) throw new Error('Unexpected RSC provider')
      return meta.buildId
    })
    return new Set(builds)
  } catch (cause) {
    signal.throwIfAborted()
    throw new RpcError('UNAVAILABLE', 'Incomplete RSC deployment snapshot', { cause })
  }
}

async function matchingProvider<T>(
  discovery: Discovery,
  target: BuildIdentity,
  signal: AbortSignal,
  use: (address: RpcAddress, peer: RpcPeer, meta: ArtifactDescription) => Promise<T>,
  exclude?: readonly RpcAddress[],
) {
  const addresses = await waitForSignal(discovery.list({ service: target.moduleId }), signal)
  let failure: unknown
  for (const address of addresses) {
    if (exclude?.some(a => a.host === address.host && a.port === address.port)) continue
    signal.throwIfAborted()
    try {
      const result = await withProvider(address, signal, async (peer, meta) => {
        if (meta.moduleId !== target.moduleId || meta.buildId !== target.buildId) return
        return use(address, peer, meta)
      })
      if (result !== undefined) return result
    } catch (error) {
      signal.throwIfAborted()
      if (!(error instanceof RpcError && error.code === 'NOT_FOUND')) failure = error
    }
  }
  if (failure) throw failure
}

function key({ moduleId, buildId }: BuildIdentity) {
  return `${moduleId}/${buildId}`
}

export function createRscResolver({ directory, discovery }: { directory: string; discovery: Discovery }) {
  const lifetime = new AbortController()
  const builds = new Map<string, ReturnType<typeof open>>()
  // The Micro client's connection and route caches are keyed by build, not just by service.
  const client = createMicroClient({
    discovery: {
      async pick({ service, exclude }, { signal = lifetime.signal } = {}) {
        const [moduleId, buildId] = service.split('/')
        return (
          (await matchingProvider(discovery, { moduleId, buildId }, signal, async address => address, exclude)) ?? null
        )
      },
    },
  })

  async function open(target: BuildIdentity) {
    const location = join(directory, target.moduleId, target.buildId)
    const cached = await readCachedBuild(location, target, lifetime.signal)
    if (cached) return cached
    const signal = AbortSignal.any([lifetime.signal, AbortSignal.timeout(30000)])
    return matchingProvider(discovery, target, signal, async (_address, peer, meta) => {
      const source = peer.stream(pullMethod, Buffer.from(JSON.stringify(target)), { signal, timeoutMs: 30000 })
      try {
        return await cacheBuild(location, meta, source, signal)
      } finally {
        await source.return()
      }
    })
  }

  return {
    async resolve({ moduleId, buildId }: BuildIdentity) {
      lifetime.signal.throwIfAborted()
      const target = buildIdentity.parse({ moduleId, buildId })
      const id = key(target)
      const existing = builds.get(id)
      if (existing) return existing
      const loading = open(target)
      builds.set(id, loading)
      let build: Awaited<ReturnType<typeof open>>
      try {
        build = await loading
        return build
      } finally {
        if (!build) builds.delete(id)
      }
    },
    renderer(target: BuildIdentity) {
      return createMicroRscRenderer(client, {
        service: key(target),
        timeoutMs: false,
        firstResponseTimeoutMs: 5000,
        readIdleTimeoutMs: 30000,
      })
    },
    async close() {
      lifetime.abort()
      await Promise.all([client.close(), Promise.allSettled(builds.values())])
      builds.clear()
    },
  }
}
