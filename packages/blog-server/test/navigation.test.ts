import assert from 'node:assert/strict'
import { test } from 'node:test'
import { encodeJson } from '@9z/gateway-shared'
import {
  decodeFrontNavigation,
  frontNavigationListMethod,
  frontNavigationPublishMethod,
  type FrontNavigation,
} from '@9z/home-shared'
import { RpcError } from '@ainess/rpc'
import { reconcileHome } from '../dist/services/navigation.js'

function deployment() {
  let saved: FrontNavigation | undefined
  let fail: 'timeout' | 'conflict' | undefined
  const writes: FrontNavigation[] = []
  const micro = {
    async request(service: string, method: string, data?: Uint8Array) {
      assert.equal(service, 'home')
      if (method === frontNavigationListMethod) return encodeJson(saved ? [saved] : [])
      assert.equal(method, frontNavigationPublishMethod)
      assert.ok(data)
      const snapshot = decodeFrontNavigation(data)
      writes.push(snapshot)
      assert.equal(snapshot.revision, (saved?.revision ?? 0) + 1)
      saved = snapshot
      if (fail === 'timeout') throw new RpcError('DEADLINE_EXCEEDED', 'lost reply')
      if (fail === 'conflict') {
        saved = { ...snapshot, entries: [] }
        throw new RpcError('INVALID_ARGUMENT', 'concurrent publication')
      }
      return encodeJson({ revision: snapshot.revision })
    },
  }
  const signal = new AbortController().signal
  return {
    writes,
    failure(mode?: typeof fail) {
      fail = mode
    },
    async publish(buildId: string, ...live: string[]) {
      const target = { moduleId: 'blog', entryId: 'latest-posts', buildId }
      return reconcileHome(micro, target, async () => new Set(live), signal)
    },
  }
}
test('Blog follows the Home revision for an upgrade and an npm rollback, including mixed deployments', async () => {
  const { writes, publish } = deployment()
  assert.equal(await publish('first'), false)
  assert.equal(await publish('first', 'first'), true)
  assert.equal(await publish('next', 'first', 'next'), false)
  assert.equal(await publish('first', 'first', 'next'), true)
  assert.equal(writes.length, 1)
  assert.equal(await publish('next', 'next'), true)
  assert.equal(await publish('first', 'next', 'first'), false)
  assert.equal(await publish('first', 'unrelated'), false)
  assert.equal(await publish('first', 'first'), true)
  assert.deepEqual(
    writes.map(row => [row.revision, row.entries.find(e => e.rsc)?.rsc?.buildId]),
    [
      [1, 'first'],
      [2, 'next'],
      [3, 'first'],
    ],
  )
})
test('an ambiguous commit is read back and a competing revision is re-evaluated before retry', async () => {
  const { writes, publish, failure } = deployment()
  failure('timeout')
  assert.equal(await publish('a', 'a'), true)
  failure('conflict')
  assert.equal(await publish('b', 'b'), false)
  failure()
  assert.equal(await publish('b', 'a', 'b'), false)
  assert.equal(await publish('b', 'b'), true)
  assert.deepEqual(
    writes.map(r => r.revision),
    [1, 2, 3],
  )
})
