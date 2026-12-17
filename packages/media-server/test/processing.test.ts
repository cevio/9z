import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { readFile, rm, stat, truncate } from 'node:fs/promises'
import { join } from 'node:path'
import test from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { userLevels } from '@9z/user-center-shared'
import { databaseUrl, startMedia } from './support/application.ts'

test('conversion recovery, publication and deletion', { skip: !databaseUrl, timeout: 90000 }, async t => {
  const { app, db, directory } = await startMedia(t)
  const { mediaLibrary: library, mediaMaintenance: jobs } = app.ctx.models
  const storage = app.ctx.mediaStorage
  const userId = randomUUID()
  const call = { caller: { userId, level: userLevels.superAdmin } }
  const internal = { caller: null }
  const video = execFileSync('ffmpeg', [
    '-loglevel',
    'error',
    '-f',
    'lavfi',
    '-i',
    'color=c=blue:s=160x128:r=15:d=5',
    '-f',
    'lavfi',
    '-i',
    'sine=frequency=220:duration=5',
    '-c:a',
    'aac',
    '-c:v',
    'libx264',
    '-movflags',
    'frag_keyframe+empty_moov',
    '-f',
    'mov',
    'pipe:1',
  ])
  const sha256 = createHash('sha256').update(video).digest('hex')
  const task = await library.create(
    {
      expectedUserId: userId,
      filename: '有声.mov',
      size: video.length,
      mediaType: 'video/quicktime',
      contentSha256: sha256,
    },
    call,
  )
  await library.append({ id: task.id, offset: 0, sha256, bytes: video }, call)
  const finish = () => library.complete({ id: task.id, sha256 }, call)
  assert.ok(storage.available && storage.poster)
  // Drive maintenance explicitly while simulating unavailable encoders and interrupted workers.
  const wake = storage.wake
  storage.wake = () => {}
  storage.poster = false
  storage.available = false
  const { id } = await finish()
  const select = () => app.ctx.models.mediaManagement.recommend({ id, enabled: true }, call)
  await library.visibility({ id, enabled: true }, call)
  await assert.rejects(select(), { status: 409 })
  const content = (kind: 'stream' | 'poster' | 'download') => library.content({ id, kind, head: false }, call)
  const status = async () => (await library.conversion({ id }, call)).status
  const { rows } = await db.query('SELECT storage_path FROM media_items WHERE id=$1', [id])
  const original = join(directory, 'files', rows[0].storage_path)
  const playback = original.replace(/\.mov$/u, '.playback.mp4')
  const poster = original.replace(/\.mov$/u, '.poster.webp')
  const simulate = (state: string) => db.query('UPDATE media_items SET playback_status=$1 WHERE id=$2', [state, id])

  await t.test('an unavailable encoder preserves only the original and cancellation is idempotent', async () => {
    assert.equal(await status(), 'pending')
    assert.equal((await content('download')).length, video.length)
    for (const kind of ['stream', 'poster'] as const) await assert.rejects(content(kind), { status: 404 })
    for (let i = 0; i < 2; i++) assert.equal((await library.cancel({ id }, call)).status, 'cancelled')
    await jobs.maintain({}, internal)
    assert.equal(await status(), 'cancelled')
    for (let i = 0; i < 2; i++) assert.equal((await library.retry({ id }, call)).status, 'pending')
    await simulate('failed')
    await assert.rejects(library.cancel({ id }, call), { status: 409 })
    assert.equal((await library.retry({ id }, call)).status, 'pending')
  })
  await t.test('recovery must never reclaim live processing or cancellation', async () => {
    const seen: string[] = []
    for (const state of ['processing', 'cancelling']) {
      storage.workers.set(id, { controller: new AbortController(), done: Promise.resolve() })
      try {
        await simulate(state)
        await jobs.maintain({}, internal)
        seen.push(await status())
      } finally {
        storage.workers.delete(id)
      }
      await jobs.maintain({}, internal)
      assert.equal(await status(), state === 'processing' ? 'pending' : 'cancelled')
    }
    assert.deepEqual(seen, ['processing', 'cancelling'])
  })
  await t.test(
    'repeated completion regenerates the poster and a real MOV produces separate audio and video',
    async () => {
      await simulate('pending')
      storage.poster = true
      await Promise.all([finish(), finish()])
      assert.equal((await content('poster')).type, 'image/webp')
      await rm(poster)
      await assert.rejects(content('poster'), { status: 404 })
      await finish()
      assert.equal((await stat(poster)).mode & 0o777, 0o600)
      storage.available = true
      storage.wake = wake
      storage.wake()
      for (let attempt = 0; attempt < 300 && (await status()) !== 'ready'; attempt++) await delay(50)
      assert.equal(await status(), 'ready')
      await select()
      assert.equal((await library.read({ id }, call)).recommended, true)
      const copy = await readFile(playback)
      assert.notDeepEqual(copy, video)
      assert.deepEqual(await readFile(original), video)
      assert.ok(copy.indexOf('moov') > 0 && copy.indexOf('moov') < copy.indexOf('mdat'))
      const keyframes = execFileSync(
        'ffmpeg',
        [
          '-v',
          'error',
          '-skip_frame',
          'nokey',
          '-i',
          playback,
          '-map',
          '0:V:0',
          '-fps_mode',
          'passthrough',
          '-f',
          'framehash',
          '-',
        ],
        { encoding: 'utf8' },
      )
      const timestamps = keyframes
        .split('\n')
        .filter(line => line.startsWith('0,'))
        .map(line => Number(line.split(',')[2]))
      assert.deepEqual(
        timestamps.map(frame => frame - timestamps[0]),
        [0, 60, 120],
      )
      assert.equal((await stat(playback)).mode & 0o777, 0o600)
      execFileSync('ffmpeg', ['-v', 'error', '-i', playback, '-map', '0:V:0', '-map', '0:a:0', '-f', 'null', '-'])
      assert.equal((await content('stream')).etag, `"${createHash('sha256').update(copy).digest('hex')}"`)
      await assert.rejects(library.cancel({ id }, call), { status: 409 })
      await assert.rejects(library.retry({ id }, call), { status: 409 })
      storage.available = false
      await truncate(playback, 1)
      await assert.rejects(content('stream'), { status: 404 })
      assert.equal(await status(), 'pending')
    },
  )
  await t.test('worker cleanup failure leaves a hidden record for the next sweep', async () => {
    const controller = new AbortController()
    const failure = new Error('cannot clean worker output')
    const done = new Promise<void>((_, reject) => {
      controller.signal.addEventListener('abort', () => reject(failure))
    })
    storage.workers.set(id, { controller, done })
    const report = storage.report
    const errors: unknown[] = []
    storage.report = error => errors.push(error)
    try {
      assert.deepEqual(await library.delete({ id }, call), { id, cleaned: false })
      assert.deepEqual(errors, [failure])
    } finally {
      storage.workers.delete(id)
      storage.report = report
    }
    await assert.rejects(content('download'), { status: 404 })
    await jobs.sweep({}, internal)
    for (const path of [original, playback, poster]) await assert.rejects(stat(path), { code: 'ENOENT' })
    await assert.rejects(library.delete({ id }, call), { status: 404 })
  })
})
