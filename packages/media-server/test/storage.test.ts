import assert from 'node:assert/strict'
import { createHash, randomUUID } from 'node:crypto'
import { readFile, writeFile, appendFile, rename, mkdir, stat, rm } from 'node:fs/promises'
import { join, dirname } from 'node:path'
import { buffer } from 'node:stream/consumers'
import test from 'node:test'
import sharp from 'sharp'
import { userLevels } from '@9z/user-center-shared'
import { databaseUrl, startMedia } from './support/application.ts'
const digest = (data: Buffer) => createHash('sha256').update(data).digest('hex')
test('media model transactions, recovery and private storage', { skip: !databaseUrl, timeout: 90000 }, async t => {
  const { app, db, directory, start } = await startMedia(t)
  const root = join(directory, 'files')
  const m = app.ctx.models.mediaLibrary
  const grants = app.ctx.models.mediaManagement
  const owner = randomUUID()
  const other = randomUUID()
  const admin = { caller: { userId: randomUUID(), level: userLevels.superAdmin } }
  const alice = { caller: { userId: owner, level: userLevels.member } }
  const bob = { caller: { userId: other, level: userLevels.member } }
  await t.test('only super admins can manage grants and cannot target a missing user or a super admin', async () => {
    for (const targetLevel of [null, userLevels.superAdmin]) {
      const input = { userId: randomUUID(), enabled: true, targetLevel }
      await assert.rejects(grants.save(input, admin), { status: 404 })
    }
    const input = { userId: owner, enabled: true, targetLevel: userLevels.member }
    await assert.rejects(grants.save(input, alice), { status: 403 })
    await assert.rejects(grants.save(input, { caller: { userId: other, level: userLevels.admin } }), { status: 403 })
    assert.equal((await db.query('SELECT 1 FROM media_grants')).rowCount, 0)
  })
  await t.test('an administrator needs a personal grant and cannot manage grants even with one', async () => {
    const manager = { caller: { userId: other, level: userLevels.admin } }
    const input = { userId: other, enabled: true, targetLevel: userLevels.admin }
    await assert.rejects(m.access({}, manager), { status: 403 })
    await grants.save(input, admin)
    assert.deepEqual(await m.access({}, manager), manager.caller)
    await assert.rejects(grants.save(input, manager), { status: 403 })
    await assert.rejects(grants.access({ ids: [other], page: 1 }, manager), { status: 403 })
    await grants.save({ ...input, enabled: false }, admin)
    await assert.rejects(m.access({}, manager), { status: 403 })
  })
  const grant = (userId: string, enabled: boolean) =>
    grants.save({ userId, enabled, targetLevel: userLevels.member }, admin)
  for (const userId of [owner, other]) await grant(userId, true)
  function create(b: Buffer, name = 'test.png', call = alice) {
    return m.create(
      {
        expectedUserId: call.caller.userId,
        contentSha256: digest(b),
        size: b.length,
        filename: name,
        mediaType: 'image/png',
      },
      call,
    )
  }
  const append = (id: string, bytes: Buffer, offset = 0) =>
    m.append({ id, offset, sha256: digest(bytes), bytes: new Uint8Array(bytes) }, alice)
  const complete = (id: string, b: Buffer) => m.complete({ id, sha256: digest(b) }, alice)
  const png = (red: number) =>
    sharp({ create: { width: 3, height: 4, channels: 4, background: { r: red, g: 2, b: 3, alpha: 0.5 } } })
      .png()
      .toBuffer()
  async function waitForBlockedOperation() {
    for (let i = 0; i < 100; i++) {
      const result = await db.query(
        'SELECT 1 FROM pg_stat_activity WHERE pg_backend_pid() = ANY(pg_blocking_pids(pid))',
      )
      if (result.rowCount) return
      await new Promise(resolve => setTimeout(resolve, 10))
    }
    assert.fail('Media operation did not wait for the lock')
  }
  const data = await png(1)
  await t.test('the upload model rejects an account change before reserving a task', async () => {
    const input = {
      expectedUserId: owner,
      filename: 'other.png',
      contentSha256: digest(data),
      size: data.length,
      mediaType: 'image/png' as const,
    }
    await assert.rejects(m.create(input, bob), { status: 409 })
    assert.deepEqual(await m.uploads({}, bob), [])
  })
  // The request has passed the entry check, but a revocation commits while it waits for the owner's lock.
  await db.query('BEGIN')
  await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', [owner])
  const blocked = create(data)
  try {
    await waitForBlockedOperation()
    await db.query('DELETE FROM media_grants WHERE owner_user_id=$1', [owner])
  } finally {
    await db.query('COMMIT')
  }
  await assert.rejects(blocked, { status: 403 })
  await grant(owner, true)
  assert.deepEqual(await m.uploads({}, alice), [])
  const concurrent = await Promise.all(Array.from({ length: 5 }, () => create(data)))
  const { id } = concurrent[0]
  assert.equal(new Set(concurrent.map(row => row.id)).size, 1)
  assert.notEqual((await create(data, 'test.png', bob)).id, id)
  await assert.rejects(m.readUpload({ id }, bob), { status: 404 })
  const staged = join(root, '.staging', `${id}.part`)
  assert.equal((await stat(staged)).mode & 0o777, 0o600)
  const half = data.subarray(0, 20)
  await writeFile(staged, half)
  await assert.rejects(append(id, Buffer.alloc(half.length)), { status: 409 })
  assert.deepEqual(await readFile(staged), half)
  assert.equal((await append(id, half)).offset, half.length)
  await assert.rejects(append(id, half), { status: 409 })
  await assert.rejects(complete(id, data), { status: 409 })
  await append(id, data.subarray(half.length), half.length)
  const reserved = randomUUID()
  const result = await db.query('UPDATE media_uploads SET media_id=$1 WHERE id=$2 RETURNING created_at', [reserved, id])
  const utc = result.rows[0].created_at.toISOString().slice(0, 10).replaceAll('-', '/')
  const file = join(root, utc, `${reserved}.png`)
  await mkdir(dirname(file), { recursive: true })
  await rename(staged, file)
  const item = await complete(id, data)
  assert.equal(item.id, reserved)
  assert.equal(item.shareId, null)
  assert.equal((await create(data)).mediaId, reserved)
  assert.equal((await complete(id, data)).id, reserved)
  assert.equal(item.width, 3)
  assert.equal(item.height, 4)
  const feature = { id: reserved, enabled: true }
  const recommended = async () => (await m.read({ id: reserved }, admin)).recommended
  await t.test('only super admins can select a public file and a fresh share always starts unselected', async () => {
    assert.equal(await recommended(), false)
    await assert.rejects(grants.recommend(feature, admin), { status: 409 })
    await m.visibility(feature, alice)
    await assert.rejects(grants.recommend(feature, alice), { status: 403 })
    await assert.rejects(grants.recommend(feature, { caller: { userId: other, level: userLevels.admin } }), {
      status: 403,
    })
    await grants.recommend(feature, admin)
    await m.visibility(feature, alice)
    assert.equal(await recommended(), true)
    await grants.recommend({ ...feature, enabled: false }, admin)
    assert.equal(await recommended(), false)
    await grants.recommend(feature, admin)
    await m.visibility({ ...feature, enabled: false }, alice)
    await m.visibility(feature, alice)
    assert.equal(await recommended(), false)
    await m.visibility({ ...feature, enabled: false }, alice)
  })
  await t.test('lazy reads send only the declared bytes and HEAD never opens the file', async () => {
    const asset = { id: reserved, kind: 'image' } as const
    const get = await m.content({ ...asset, head: false }, alice)
    const head = await m.content({ ...asset, head: true }, alice)
    try {
      await appendFile(file, 'extra')
      assert.deepEqual(await buffer(get.bytes), data)
      await rm(file)
      assert.equal((await buffer(head.bytes)).length, 0)
    } finally {
      await writeFile(file, data, { mode: 0o600 })
    }
  })
  await t.test('revocation while waiting on a completed upload prevents returning the media', async () => {
    await db.query('BEGIN')
    await db.query('SELECT id FROM media_uploads WHERE id=$1 FOR UPDATE', [id])
    const repeat = complete(id, data)
    try {
      await waitForBlockedOperation()
      await grant(owner, false)
    } finally {
      await db.query('ROLLBACK')
    }
    try {
      await assert.rejects(repeat, { status: 403 })
    } finally {
      await grant(owner, true)
    }
  })
  await t.test('deduplication cannot report a missing original as a ready upload', async () => {
    await rename(file, staged)
    try {
      await assert.rejects(create(data), { status: 409 })
      await assert.rejects(complete(id, data), { status: 404 })
      await assert.rejects(m.readUpload({ id }, alice), { status: 404 })
    } finally {
      await rename(staged, file)
    }
  })
  await assert.rejects(m.discard({ id }, alice), { status: 409 })
  const bad = Buffer.from('<svg/>')
  const invalid = await create(bad)
  await append(invalid.id, bad)
  await assert.rejects(complete(invalid.id, bad), { status: 400 })
  await m.discard({ id: invalid.id }, alice)
  await t.test('a readable header alone cannot publish an undecodable image', async () => {
    const truncated = data.subarray(0, -20)
    assert.equal((await sharp(truncated).metadata()).width, 3)
    const task = await create(truncated)
    await append(task.id, truncated)
    await assert.rejects(complete(task.id, truncated), { status: 400 })
    assert.equal((await m.readUpload({ id: task.id }, alice)).status, 'uploading')
    await m.discard({ id: task.id }, alice)
  })
  for (let index = 2; index <= 12; index++) {
    const b = await png(index)
    const task = await create(b)
    await append(task.id, b)
    await complete(task.id, b)
  }
  await db.query('UPDATE media_items SET created_at=$1', [new Date()])
  const first = await m.list({}, alice)
  assert.equal(first.items.length, 10)
  assert.ok(first.nextCursor)
  const last = await m.list({ cursor: first.nextCursor }, alice)
  assert.equal(last.nextCursor, null)
  assert.equal(new Set([...last.items, ...first.items].map(f => f.id)).size, 12)
  assert.equal((await m.list({}, bob)).items.length, 0)
  await t.test('admin pagination joins only the matching owner and lists every upload once', async () => {
    const pages = await Promise.all([1, 2].map(page => grants.uploads({ page }, admin)))
    assert.deepEqual(
      pages.map(p => p.total),
      [13, 13],
    )
    const rows = pages.flatMap(p => p.items)
    assert.equal(new Set(rows.map(row => row.id)).size, 13)
    assert.equal(rows.filter(row => row.mediaId && row.owner === owner).length, 12)
    assert.equal(rows.find(row => row.owner === other)?.mediaId, null)
    assert.equal((await grants.uploads({ page: 1, visibility: 'private' }, admin)).total, 12)
  })
  await Promise.all(first.items.map(f => m.setTags({ id: f.id, names: [' 夜  景 ', '夜 景', 'Ａ', 'a'] }, alice)))
  const tags = await m.tags({}, alice)
  assert.equal(tags.length, 2)
  assert.equal(tags[0].imageCount, 10)
  await assert.rejects(m.list({ tagId: tags[0].id }, bob), { status: 404 })
  await Promise.all(first.items.map(f => m.setTags({ id: f.id, names: [] }, alice)))
  assert.deepEqual(await m.tags({}, alice), [])
  const share = await m.visibility({ id: reserved, enabled: true }, alice)
  assert.ok(share.shareId)
  await grants.recommend(feature, admin)
  assert.equal((await m.list({ visibility: 'public' }, alice)).items.length, 1)
  await Promise.all([
    m.visibility({ id: reserved, enabled: true }, alice).catch(e => assert.equal(e.status, 403)),
    grant(owner, false),
  ])
  await grant(owner, true)
  assert.equal((await m.read({ id: reserved }, alice)).shareId, null)
  assert.equal(await recommended(), false)
  await m.delete({ id: reserved }, alice)
  await assert.rejects(grants.recommend(feature, admin), { status: 404 })
  await assert.rejects(complete(id, data), { status: 404 })
  await assert.rejects(m.readUpload({ id }, alice), { status: 404 })
  assert.equal((await grants.uploads({ page: 1, status: 'deleted' }, admin)).total, 1)
  await assert.rejects(stat(file), { code: 'ENOENT' })
  await t.test('accepted formats preserve the original bytes, transparency and per-frame dimensions', async () => {
    const raw = Buffer.concat([Buffer.alloc(4 * 2 * 3, 28), Buffer.alloc(4 * 2 * 3, 200)])
    for (const format of ['jpeg', 'png', 'webp', 'gif', 'avif'] as const) {
      const bytes =
        format === 'gif'
          ? await sharp(raw, { raw: { width: 3, height: 4, channels: 4, pageHeight: 2 } })
              .gif({ delay: [100, 200] })
              .toBuffer()
          : await sharp(raw, { raw: { width: 3, height: 4, channels: 4 } })
              .toFormat(format)
              .toBuffer()
      const mediaType = `image/${format}` as const
      const sha256 = digest(bytes)
      const upload = await m.create(
        {
          expectedUserId: other,
          filename: `格式.${format}`,
          size: bytes.length,
          mediaType,
          contentSha256: sha256,
        },
        bob,
      )
      await m.append({ id: upload.id, offset: 0, bytes, sha256 }, bob)
      const item = await m.complete({ id: upload.id, sha256 }, bob)
      assert.equal(item.width, 3)
      assert.equal(item.height, format === 'gif' ? 2 : 4)
      assert.equal(item.conversion.status, 'not-applicable')
      const result = await m.content({ id: item.id, kind: 'image', head: false }, bob)
      assert.equal(result.type, mediaType)
      assert.deepEqual(await buffer(result.bytes), bytes)
      await m.delete({ id: item.id }, bob)
    }
  })
  await t.test('filename and size limits are checked without allocating a large file', async () => {
    const valid = {
      expectedUserId: owner,
      contentSha256: digest(data),
      filename: 'a'.repeat(255),
      size: 2 ** 40,
      mediaType: 'image/png',
    }
    const schema = m.create.inputSchema
    assert.ok(schema.safeParse(valid).success)
    for (const filename of ['', 'a'.repeat(256), 'test/a.png', 'test\\a.png', 'a\nb.png']) {
      assert.equal(schema.safeParse({ ...valid, filename }).success, false)
    }
    for (const size of [0, 2 ** 40 + 1]) assert.equal(schema.safeParse({ ...valid, size }).success, false)
    assert.equal(schema.safeParse({ ...valid, mediaType: 'image/svg+xml' }).success, false)
  })
  const pending = await create(data)
  await db.query("UPDATE media_uploads SET updated_at=now()-interval '11 minutes' WHERE id=$1", [pending.id])
  const alive = await create(await png(90))
  await app.stop()
  const restarted = await start()
  for (let i = 0; i < 100; i++) {
    if (!(await db.query('SELECT 1 FROM media_uploads WHERE id=$1', [pending.id])).rowCount) break
    await new Promise(r => setTimeout(r, 30))
  }
  await assert.rejects(restarted.ctx.models.mediaLibrary.readUpload({ id: pending.id }, alice), { status: 404 })
  assert.equal((await restarted.ctx.models.mediaLibrary.readUpload({ id: alive.id }, alice)).offset, 0)
  assert.equal((await restarted.ctx.models.mediaLibrary.list({}, alice)).items.length, 10)
  await rm(join(root, '.staging', `${alive.id}.part`))
  await restarted.ctx.models.mediaLibrary.discard({ id: alive.id }, alice)
})
