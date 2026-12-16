import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { rscArtifactMethods } from '@9z/rsc-shared/artifacts'
import { createRscResolver, listRscBuilds } from '@9z/rsc-shared/resolver'
import { RpcPeer, RpcServer, type RpcMethod, type RpcCall, rpcPayloadLimit } from '@ainess/rpc'
import { openRscArtifact } from '@ainess/rsc/artifact'
import { RSC_FLIGHT_RUNTIME, RSC_MANIFEST } from '@ainess/rsc/manifest'
import { createRscRpcMethod } from '@ainess/rsc/micro'

const target = { moduleId: 'docs', buildId: 'v1' }
const contents = Buffer.alloc(2 * rpcPayloadLimit() + 1, 84)
async function fixture(t: TestContext) {
  const dir = await mkdtemp(join(tmpdir(), '9z-rsc-artifacts-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const root = join(dir, 'service')
  const directory = join(dir, 'cache')
  await mkdir(root)
  const file = 'nested/page.mjs'
  await mkdir(join(root, 'nested'))
  await writeFile(join(root, file), contents)
  await writeFile(
    join(root, RSC_MANIFEST),
    JSON.stringify({
      version: 1,
      ...target,
      runtime: RSC_FLIGHT_RUNTIME,
      entries: ['page'],
      targets: { server: file },
      files: [{ path: file, size: contents.length, sha256: createHash('sha256').update(contents).digest('hex') }],
    }),
  )
  const methods = rscArtifactMethods(await openRscArtifact(root))
  const listen = async (methods: readonly RpcMethod[]) => {
    const server = await RpcServer.listen({ host: '127.0.0.1', port: 0, methods })
    t.after(() => server.close())
    return server.address
  }
  const resolver = (list: () => Promise<{ host: string; port: number }[]>) => {
    const remote = createRscResolver({ directory, discovery: { list } })
    t.after(() => remote.close())
    return remote
  }
  return { root, directory, file, methods, listen, resolver }
}

test('build discovery checks every listed replica and never treats a failed check as an offline build', async t => {
  const { methods, listen } = await fixture(t)
  const a = await listen(methods)
  const b = await listen(methods)
  const unknown = await listen([])
  const signal = new AbortController().signal
  const discover = (addresses: (typeof a)[], moduleId = target.moduleId) =>
    listRscBuilds(
      {
        async list({ service }) {
          assert.equal(service, moduleId)
          return addresses
        },
      },
      moduleId,
      signal,
    )
  assert.deepEqual(await discover([a, b]), new Set([target.buildId]))
  assert.deepEqual(await discover([]), new Set())
  await assert.rejects(discover([a, unknown]), { code: 'UNAVAILABLE' })
  await assert.rejects(discover([a], 'other'), { code: 'UNAVAILABLE' })
  const stop = new AbortController()
  const pending = listRscBuilds({ list: () => new Promise(() => {}) }, target.moduleId, stop.signal)
  stop.abort()
  await assert.rejects(pending, { name: 'AbortError' })
})

test('pull serves only the exact published target and takes no filesystem path', async t => {
  const { methods, listen } = await fixture(t)
  const peer = await RpcPeer.connect(await listen(methods))
  t.after(() => peer.close())
  await assert.rejects(peer.request('rsc.artifact.describe', Buffer.from('x')), { code: 'INVALID_ARGUMENT' })
  const describe = JSON.parse(Buffer.from(await peer.request('rsc.artifact.describe')).toString())
  assert.equal(describe.buildId, target.buildId)
  assert.equal(describe.moduleId, target.moduleId)
  const pull = (body: unknown) => peer.stream('rsc.artifact.pull', Buffer.from(JSON.stringify(body))).next()
  await assert.rejects(pull({ ...target, buildId: 'v2' }), { code: 'NOT_FOUND' })
  await assert.rejects(pull({ ...target, path: '../private' }), { code: 'INVALID_ARGUMENT' })
})

test('concurrent requests share the pull, a second cache writer and a disconnected restart reuse the verified build', async t => {
  const { methods, listen, directory, file, resolver } = await fixture(t)
  const address = await listen(methods)
  let calls = 0
  const list = async () => {
    calls++
    return [address]
  }
  const one = resolver(list)
  const two = resolver(list)
  const [a, b, c] = await Promise.all([one.resolve(target), one.resolve(target), two.resolve(target)])
  assert.ok(a)
  assert.equal(a, b)
  assert.equal(a.root, c?.root)
  assert.equal(calls, 2)
  assert.deepEqual(await readdir(join(directory, 'docs')), ['v1'])
  assert.deepEqual(await readFile(join(a.root, file)), contents)
  const restarted = resolver(async () => assert.fail('a warm cache must work offline'))
  assert.equal((await restarted.resolve(target))?.root, a.root)
  assert.equal(await one.resolve({ ...target, buildId: 'v0' }), undefined)
  await assert.rejects(one.resolve({ ...target, buildId: '..' }))
})

test('bad bytes never become visible and a later request can recover', async t => {
  const {
    methods: [describe, pull],
    listen,
    directory,
    resolver,
  } = await fixture(t)
  const bad = await listen([
    describe,
    {
      ...pull,
      async *handle(call: RpcCall) {
        let index = 0
        for await (const bytes of await pull.handle(call)) {
          if (++index === 2) yield Buffer.alloc(bytes.length)
          else yield bytes
        }
      },
    },
  ])
  const good = await listen([describe, pull])
  let addresses = [bad]
  const remote = resolver(async () => addresses)
  await assert.rejects(remote.resolve(target), /SHA-256/)
  assert.deepEqual(await readdir(join(directory, 'docs')), [])
  addresses = [bad, good]
  assert.ok(await remote.resolve(target))
})

test('a manifest rejected during transfer must not become an offline cache hit', async t => {
  const {
    methods: [describe, pull],
    listen,
    resolver,
    directory,
    root,
  } = await fixture(t)
  const manifest = await readFile(join(root, RSC_MANIFEST))
  const changed = Buffer.from(JSON.stringify({ ...JSON.parse(manifest.toString()), extraField: true }))
  const address = await listen([
    {
      ...describe,
      handle(call: RpcCall) {
        const meta = JSON.parse(describe.handle(call).toString())
        const sha256 = createHash('sha256').update(changed).digest('hex')
        return Buffer.from(JSON.stringify({ ...meta, sha256, manifestSize: changed.length }))
      },
    },
    {
      ...pull,
      async *handle(call: RpcCall) {
        const stream = pull.handle(call)
        await stream.next()
        yield changed
        yield* stream
      },
    },
  ])
  await assert.rejects(resolver(async () => [address]).resolve(target), /manifest/u)
  assert.deepEqual(await readdir(join(directory, 'docs')), [])
  assert.equal(await resolver(async () => []).resolve(target), undefined)
})

test('render and pull pick the matching replica even when another build is listed first', async t => {
  const {
    methods: [describe, pull],
    listen,
    resolver,
  } = await fixture(t)
  const old = await listen([
    {
      ...describe,
      handle: async (call: RpcCall) => {
        const description = JSON.parse(Buffer.from(await describe.handle(call)).toString())
        return Buffer.from(JSON.stringify({ ...description, buildId: 'old' }))
      },
    },
  ])
  const current = await listen([
    describe,
    pull,
    createRscRpcMethod({
      async render() {
        return {
          flight: (async function* () {
            yield Uint8Array.of(42)
          })(),
          async close() {},
        }
      },
    }),
  ])
  const remote = resolver(async () => [old, current])
  assert.ok(await remote.resolve(target))
  const stream = await remote
    .renderer(target)
    .render({ target: { ...target, entryId: 'page' }, input: null, context: null })
  const bytes = []
  for await (const chunk of stream.flight) bytes.push(...chunk)
  await stream.close()
  assert.deepEqual(bytes, [42])
})

test('shutdown aborts a stalled pull and removes staging files', async t => {
  const {
    methods: [describe, pull],
    listen,
    resolver,
    directory,
  } = await fixture(t)
  let start: () => void
  const started = new Promise<void>(resolve => {
    start = resolve
  })
  const stalled = await listen([
    describe,
    {
      ...pull,
      async *handle({ signal }: RpcCall) {
        start()
        await new Promise<void>(done => signal.addEventListener('abort', () => done(), { once: true }))
        yield new Uint8Array()
      },
    },
  ])
  const remote = resolver(async () => [stalled])
  const rejected = assert.rejects(remote.resolve(target))
  await started
  await remote.close()
  await rejected
  assert.deepEqual(await readdir(join(directory, 'docs')), [])
})
