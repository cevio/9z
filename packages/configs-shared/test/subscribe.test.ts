import assert from 'node:assert/strict'
import test from 'node:test'
import { setTimeout as wait } from 'node:timers/promises'
import {
  configMessageFrames,
  decodeConfigWatchRequest,
  encodeConfigMessage,
  type ConfigMessage,
} from '@ainess/config-center-shared'
import { RpcError } from '@ainess/rpc'
import type { MicroClient } from '@ainess/micro'
import { defineConfigs, field, subscribeConfigs, validateValues } from '@9z/configs-shared'

const reading = defineConfigs({
  namespace: 'blog',
  key: 'reading',
  definitionRevision: 1,
  title: '阅读',
  publisher: '博客',
  description: '文章',
  shared: ['size'],
  fields: {
    size: field.integer({ label: '每页', default: 5, options: [5, 10, 15] }),
    hidden: field.boolean({ label: '其他', default: true }),
  },
})
function* snapshot(revision: number, size: number, namespace = 'blog') {
  const message: ConfigMessage = {
    type: 'snapshot',
    epoch: '1',
    revision,
    configs: [{ namespace, values: [{ path: ['reading', 'size'], value: size }] }],
  }
  yield* configMessageFrames(encodeConfigMessage(message))
}

test('explicit shared fields only, no unknown values, no invalid choice or default', async () => {
  assert.deepEqual(validateValues(reading, { size: 5, hidden: true }), { size: 5, hidden: true })
  for (const bad of [{ size: 5 }, { size: 6, hidden: true }, { size: 10, hidden: true, extra: 1 }])
    assert.throws(() => validateValues(reading, bad))
  assert.throws(() =>
    defineConfigs({ ...reading, fields: { ...reading.fields, size: { ...reading.fields.size, default: 6 } } }),
  )
  for (const fields of [['hidden'], [], ['size', 'size']] as ('hidden' | 'size')[][]) {
    await assert.rejects(
      subscribeConfigs(
        {
          stream() {
            throw Error('must never connect')
          },
        },
        reading,
        { fields: fields as 'size'[], signal: AbortSignal.timeout(500), onChange() {} },
      ),
      /fields/,
    )
  }
})
test('first snapshot, heartbeat, duplicates, rollback, gap, failed application and reconnect are serialized', {
  timeout: 5000,
}, async () => {
  const lifetime = new AbortController()
  const accepted: number[] = []
  let calls = 0,
    busy = false,
    attempts = 0
  const client: Pick<MicroClient, 'stream'> = {
    async *stream(id, name, data, opts) {
      calls++
      assert.equal(id, 'configs')
      assert.equal(name, 'config.watch')
      assert.equal(opts?.timeoutMs, false)
      assert.ok(data)
      assert.deepEqual(decodeConfigWatchRequest(data).subscriptions, [
        { namespace: 'blog', paths: [['reading', 'size']] },
      ])
      if (calls === 1) throw new RpcError('UNAVAILABLE')
      if (calls === 2) {
        yield* snapshot(1, 5)
        yield* configMessageFrames(encodeConfigMessage({ type: 'heartbeat' }))
        yield* snapshot(1, 5)
        yield* snapshot(2, 5)
        yield* snapshot(1, 10)
        yield* snapshot(6, 10)
        return
      }
      yield* snapshot(6, 10)
      yield* snapshot(7, 15)
    },
  }
  await subscribeConfigs(client, reading, {
    fields: ['size'],
    signal: lifetime.signal,
    async onChange(next) {
      assert.equal(busy, false)
      busy = true
      await wait(2)
      busy = false
      if (next.size === 10 && ++attempts === 1) throw Error('failed to apply')
      accepted.push(next.size)
      if (next.size === 15) lifetime.abort()
    },
  })
  assert.deepEqual(accepted, [5, 10, 15])
  assert.equal(calls, 3)
  assert.equal(attempts, 2)
})
test('permanent errors, unrelated or malformed snapshots never reach a callback', async () => {
  for (const problem of ['forbidden', 'owner', 'value']) {
    let tries = 0
    const stream = async function* () {
      tries++
      if (problem === 'forbidden') throw new RpcError('INVALID_ARGUMENT')
      yield* snapshot(1, problem === 'value' ? 99 : 5, problem === 'owner' ? 'home' : 'blog')
    }
    let count = 0
    await assert.rejects(
      subscribeConfigs({ stream }, reading, {
        signal: AbortSignal.timeout(1000),
        onChange() {
          count++
        },
      }),
    )
    assert.equal(tries, 1)
    assert.equal(count, 0)
  }
})
test('cancelling a pending callback stops delivery and never retries its failure', async () => {
  const lifetime = new AbortController()
  const changes: number[] = []
  let attempts = 0
  const task = subscribeConfigs(
    {
      async *stream() {
        attempts++
        yield* snapshot(1, 5)
        yield* snapshot(2, 10)
      },
    },
    reading,
    {
      signal: lifetime.signal,
      async onChange(value) {
        changes.push(value.size)
        lifetime.abort()
        await wait(1)
        throw new Error('cancelled')
      },
      onError() {
        assert.fail('cancellation should not be reported as a failed application')
      },
    },
  )
  await task
  assert.equal(attempts, 1)
  assert.deepEqual(changes, [5])
})

test('abort before connect or during backoff never opens another connection', async () => {
  for (const before of [true, false]) {
    let count = 0
    const lifetime = new AbortController()
    if (before) lifetime.abort()
    const watch = subscribeConfigs(
      {
        stream() {
          count++
          throw new RpcError('UNAVAILABLE')
        },
      },
      reading,
      { signal: lifetime.signal, onChange() {} },
    )
    await wait(5)
    lifetime.abort()
    await watch
    assert.equal(count, before ? 0 : 1)
  }
})
