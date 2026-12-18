import { createServer } from 'node:http'
import { once } from 'node:events'
import sharp from 'sharp'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'
import { randomBytes, randomUUID } from 'node:crypto'
import test from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { chromium, type Locator } from 'playwright-core'
import { createAdminApp } from '@9z/admin-server'
import { createAuthCenterApp } from '@9z/auth-center-server'
import {
  authCenter,
  decodeAuthorizationResult,
  encodeAuthorizationCommand,
  webAuthorizationMethod,
} from '@9z/auth-center-shared'
import { AuthorizationScene, authStartLocation } from '@9z/auth-center-shared/scene'
import type {} from '@9z/configs-shared'
import { homeContributions, listFrontNavigation, getHomeLayout, saveHomeLayout, getHomePreview } from '@9z/home-shared'
import { createHomeApp } from '@9z/home-server'
import { createUserCenterApp } from '@9z/user-center-server'
import { startTestGateway } from '@9z/gateway-server/testing'
import { databaseUrl, startMedia } from './support/application.ts'

function deferred() {
  let resolve!: () => void
  const promise = new Promise<void>(done => {
    resolve = done
  })
  return { promise, resolve }
}

test('private media and super admin access through Gateway', {
  skip: !databaseUrl,
  timeout: 120000,
}, async t => {
  const { app, db, registry, directory, cleanup } = await startMedia(t)
  const { micro } = app.ctx
  const settings = app.ctx.businessConfigs
  const config = settings.definitions.find(def => def.key === 'home')
  assert.ok(config)
  const home = await createHomeApp(registry.address).start()
  cleanup.defer(() => home.stop())
  const admin = await createAdminApp(registry.address).start()
  cleanup.defer(() => admin.stop())
  const auth = await createAuthCenterApp(registry.address).start()
  cleanup.defer(() => auth.stop())
  const users = await createUserCenterApp(registry.address).start()
  cleanup.defer(() => users.stop())
  const origin = await startTestGateway(registry.address, cleanup, directory)
  const session = async (userId: string) => {
    const checked = decodeAuthorizationResult(
      'check',
      await micro.request(
        authCenter,
        webAuthorizationMethod,
        encodeAuthorizationCommand('check', { cookie: '', scene: AuthorizationScene.Web }),
      ),
    )
    assert.ok(checked.ok && checked.value.kind === 'login_required')
    const identity = { userId, authTime: Date.now(), credentialEpoch: null }
    const applied = decodeAuthorizationResult(
      'apply',
      await micro.request(
        authCenter,
        webAuthorizationMethod,
        encodeAuthorizationCommand('apply', { flow: checked.value.flow, identity }),
      ),
    )
    assert.ok(applied.ok)
    const cookie = applied.value.headers?.['set-cookie']
      ?.find(line => line.startsWith('__Host-9z_session='))
      ?.split(';')[0]
    assert.ok(cookie)
    return cookie
  }
  const [a, b, adminId, root] = Array.from({ length: 4 }, () => randomUUID())
  await db.query(
    `INSERT INTO users(id,email,password_hash,level) VALUES
  ($1,'a@example.org','x',0),($2,'b@example.org','x',0),($3,'admin@example.org','x',1),($4,'root@example.org','x',2)`,
    [a, b, adminId, root],
  )
  const [alice, bob, manager, superuser] = await Promise.all([a, b, adminId, root].map(session))
  const get = (path: string, cookie = '', headers: Record<string, string> = {}, method = 'GET') =>
    fetch(origin + path, { method, headers: { cookie, ...headers }, redirect: 'manual' })
  const post = async (path: string, body: unknown, cookie: string, status = 200) => {
    const response = await fetch(`${origin}/-/media/${path}`, {
      method: 'POST',
      headers: { cookie, origin, 'sec-fetch-site': 'same-origin', 'content-type': 'application/json' },
      body: JSON.stringify(body),
    })
    const text = await response.text()
    assert.equal(response.status, status, `${path} ${text.slice(0, 160)}`)
    return JSON.parse(text).data
  }
  const grant = (userId: string, enabled = true, status = 200) =>
    post('manage/save', { userId, enabled }, superuser, status)
  for (const path of ['library', 'photos', 'videos', 'upload', 'tags', `tags?id=${a}`]) {
    const target = `/media/${path}`
    const anonymous = await get(target)
    assert.equal(anonymous.status, 302)
    assert.equal(anonymous.headers.get('location'), authStartLocation(AuthorizationScene.Web, target))
    assert.equal((await get(`/media/${path}`, manager)).status, 403)
  }
  await post('list', {}, '', 401)
  await post('access', {}, manager, 403)
  assert.equal((await post('access', {}, superuser)).userId, root)
  for (const [headers, status] of [
    [{}, 200],
    [{ 'sec-fetch-site': 'cross-site', origin: 'https://other.example' }, 403],
  ] as const) {
    const check = await fetch(`${origin}/-/media/manage/save`, {
      method: 'POST',
      headers: { cookie: superuser, 'content-type': 'application/json', ...headers },
      body: JSON.stringify({ userId: a, enabled: false }),
    })
    assert.equal(check.status, status)
  }
  await post('list', {}, alice, 403)
  await post('manage/save', { userId: a, enabled: true }, manager, 403)
  const forbidden = await get('/media/library', alice)
  assert.equal(forbidden.status, 403)
  assert.match(await forbidden.text(), /你没有媒体访问权限/u)
  await grant(randomUUID(), true, 404)
  await grant(root, true, 404)
  await post('manage/save', { userId: adminId, enabled: true, targetLevel: 0 }, superuser, 400)
  await grant(a)
  await grant(b)
  await t.test('the grant directory includes members and administrators but excludes super admins', async () => {
    const directory = await post('manage/access', {}, superuser)
    assert.equal(directory.total, 3)
    assert.deepEqual(
      directory.items.map((row: { id: string }) => row.id),
      [a, b, adminId].sort(),
    )
    const pending = await post('manage/access', { keyword: 'admin@', enabled: false }, superuser)
    assert.equal(pending.total, 1)
    assert.equal(pending.items[0].id, adminId)
    assert.equal((await post('manage/access', { keyword: 'root@' }, superuser)).total, 0)
  })
  const wrongAccount = { filename: 'test.png', mediaType: 'image/png', size: 1, contentSha256: '0'.repeat(64) }
  await post('uploads/create', { ...wrongAccount, expectedUserId: a }, bob, 409)
  assert.deepEqual(await post('uploads/list', {}, bob), [])
  const image = await sharp({ create: { width: 4, height: 3, channels: 4, background: 'red' } })
    .png()
    .toBuffer()
  async function upload(data: Buffer, filename: string, mediaType: string, cookie: string) {
    const sha256 = createHash('sha256').update(data).digest('hex')
    const fields = {
      filename,
      mediaType,
      size: data.length,
      contentSha256: sha256,
      expectedUserId: cookie === alice ? a : b,
    }
    const { id } = await post('uploads/create', fields, cookie)
    assert.equal((await post('uploads/create', fields, cookie)).id, id)
    await post('uploads/read', { id }, manager, 403)
    const chunk = async (offset: number, hash: string, token: string) => {
      const body = new FormData()
      body.append('file', new Blob([new Uint8Array(data)]), 'part')
      for (const [key, value] of Object.entries({ id, offset: String(offset), sha256: hash })) body.append(key, value)
      return fetch(`${origin}/-/media/uploads/chunk`, {
        method: 'POST',
        body,
        headers: { cookie: token, origin, 'sec-fetch-site': 'same-origin' },
      })
    }
    assert.equal((await chunk(0, sha256, cookie === alice ? bob : alice)).status, 404)
    assert.equal((await chunk(0, '0'.repeat(64), cookie)).status, 400)
    assert.equal((await chunk(1, sha256, cookie)).status, 409)
    assert.equal((await chunk(0, sha256, cookie)).status, 200)
    const media = await post('uploads/complete', { id, sha256 }, cookie)
    assert.equal((await post('uploads/complete', { id, sha256 }, cookie)).id, media.id)
    return media.id as string
  }
  const first = await upload(image, '图.png', 'image/png', alice)
  const second = await upload(image, '图.png', 'image/png', bob)
  assert.notEqual(first, second)
  const visibility = (enabled: boolean, who = alice, code = 200) =>
    post('items/visibility', { id: first, enabled }, who, code)
  const share = (key: string) => `/-/media/public?id=${key}`
  assert.equal((await post('items/read', { id: first }, alice)).shareId, null)
  assert.equal((await get(share(first))).status, 404)
  await visibility(true, bob, 404)
  await visibility(true, superuser, 404)
  const recommend = (id: string, enabled: boolean, who = superuser, code = 200) =>
    post('manage/recommend', { id, enabled }, who, code)
  await recommend(first, true, '', 401)
  await recommend(first, true, alice, 403)
  await recommend(first, true, manager, 403)
  await recommend(first, true, superuser, 409)
  await post('manage/recommend', { id: first, enabled: true, owner: a }, superuser, 400)
  const { shareId } = await visibility(true)
  assert.ok(shareId && shareId !== first)
  const blocks = homeContributions(await listFrontNavigation(micro)).filter(b => b.namespace === 'media')
  const photos = blocks.find(b => b.title === '精选图片')
  const videos = blocks.find(b => b.title === '精选视频')
  assert.ok(photos && videos)
  assert.deepEqual(settings.read(config), {
    imageLimit: 6,
    videoLimit: 3,
    imageOrder: '最近推荐',
    videoOrder: '最近推荐',
  })
  const homepage = async () => (await get('/')).text()
  const featuredPhotos = () => getHomePreview(micro, photos)
  await t.test('only explicitly selected public items appear in the two optional blocks', async () => {
    assert.deepEqual((await featuredPhotos()).items, [])
    assert.equal((await get('/-/media/navigation/home/preview')).status, 404)
    assert.equal((await get('/-/media/rsc/render')).status, 404)
    await assert.rejects(getHomePreview(micro, { ...photos, id: 'unknown' }), { code: 'NOT_FOUND' })
    await recommend(first, true)
    assert.deepEqual(await featuredPhotos(), { kind: 'gallery', format: 'image', items: [{ src: share(shareId) }] })
    const layout = await getHomeLayout(micro)
    assert.deepEqual(layout.blocks, [])
    assert.doesNotMatch(await homepage(), /精选图片/u)
    assert.deepEqual(
      await saveHomeLayout(micro, {
        revision: layout.revision,
        blocks: blocks.map(({ id, namespace }) => ({ id, namespace, kind: 'rsc' })),
      }),
      { revision: 1 },
    )
    const html = await homepage()
    assert.match(html, /精选图片/u)
    assert.ok(html.includes(share(shareId)))
    assert.doesNotMatch(html, /精选视频|图.png|a@example.org/u)
    assert.ok(!html.includes(first))
    await recommend(first, false)
    assert.doesNotMatch(await homepage(), /精选图片/u)
    assert.equal((await get(share(shareId))).status, 200)
    await recommend(first, true)
  })
  await t.test('home settings change the selection independently of the saved layout', async () => {
    const other = await post('items/visibility', { id: second, enabled: true }, bob)
    await recommend(second, true)
    await recommend(first, false)
    await recommend(first, true)
    settings.apply(config, { imageLimit: 1 })
    assert.deepEqual((await featuredPhotos()).items, [{ src: share(shareId) }])
    await db.query('UPDATE users SET forbidden=true WHERE id=$1', [a])
    try {
      assert.deepEqual((await featuredPhotos()).items, [{ src: share(other.shareId) }])
    } finally {
      await db.query('UPDATE users SET forbidden=false WHERE id=$1', [a])
    }
    settings.apply(config, { imageOrder: '最新上传' })
    assert.deepEqual((await featuredPhotos()).items, [{ src: share(other.shareId) }])
    settings.apply(config, { imageLimit: 6, imageOrder: '最近推荐' })
    await post('items/visibility', { id: second, enabled: false }, bob)
  })
  const shared = await get(share(shareId))
  assert.equal(shared.status, 200)
  assert.equal(shared.headers.get('content-type'), 'image/png')
  assert.deepEqual(Buffer.from(await shared.arrayBuffer()), image)
  assert.ok(!shared.headers.get('content-disposition')?.includes(encodeURIComponent('图')))
  await t.test('a public stream grants no file page, metadata, tag or library access', async () => {
    for (const id of [first, shareId]) {
      await post('items/read', { id }, '', 401)
      await post('items/read', { id }, bob, 404)
      assert.equal((await get(`/media/watch?id=${id}`)).status, 404)
      assert.equal((await get(`/media/watch?id=${id}`, alice)).status, 404)
      assert.equal((await get(`/media/photos?id=${id}`, alice)).status, 400)
      assert.equal((await get(`/media/photos?id=${id}`, bob)).status, 400)
    }
    await post('tags', {}, '', 401)
    await post('list', { visibility: 'public' }, '', 401)
    assert.equal((await post('list', { visibility: 'public' }, bob)).items.length, 0)
  })
  await visibility(false)
  assert.equal((await get(share(shareId))).status, 404)
  const reopened = await visibility(true)
  assert.notEqual(reopened.shareId, shareId)
  assert.deepEqual((await featuredPhotos()).items, [])
  await recommend(first, true)
  const file = `/-/media/items/download?id=${first}`
  await t.test('external embeds must use a public link even if the browser sends a session', async () => {
    const foreign = { origin: 'https://other.example' }
    const preview = `/-/media/items/image?id=${first}`
    assert.equal((await get(preview, alice, foreign)).status, 403)
    assert.equal((await get(preview, alice, foreign, 'HEAD')).status, 403)
    assert.equal((await get(preview, alice, { 'sec-fetch-site': 'none' })).status, 200)
    assert.equal((await get(share(reopened.shareId), '', foreign)).status, 200)
  })
  for (const [cookie, expected] of [
    ['', 401],
    [manager, 403],
    [bob, 404],
    [alice, 200],
    [superuser, 200],
  ] as const) {
    const res = await get(file, cookie)
    assert.equal(res.status, expected)
    if (expected === 200) assert.deepEqual(Buffer.from(await res.arrayBuffer()), image)
    const head = await get(file, cookie, {}, 'HEAD')
    assert.equal(head.status, expected)
    if (expected === 200) assert.equal(head.headers.get('content-length'), String(image.length))
  }
  await post('items/tags', { id: first, names: ['猫', ' 猫 ', 'Ａ', 'a'] }, alice)
  await post('items/tags', { id: first, names: [] }, bob, 404)
  await post('items/read', { id: first }, bob, 404)
  assert.equal((await post('items/read', { id: first }, superuser)).id, first)
  const tags = await post('tags', {}, alice)
  assert.equal(tags[0].imageCount, 1)
  assert.equal((await post('list', { tagId: tags[0].id }, alice)).items[0].id, first)
  await post('items/tags', { id: first, names: ['  '] }, alice, 400)
  await post('items/tags', { id: first, names: ['猫', 'A'] }, alice)
  assert.equal((await post('tags', {}, alice))[0].imageCount, 1)
  assert.equal((await get(`/media/tags?id=${tags[0].id}`, bob)).status, 404)
  assert.equal((await get(`/-/media/items/poster?id=${first}`, alice)).status, 404)
  await post('items/delete', { id: first }, superuser, 404)
  assert.equal((await post('tags', {}, alice)).length, 2)
  assert.equal((await post('tags', {}, bob)).length, 0)
  assert.equal((await post('manage/uploads', {}, superuser)).total, 2)
  assert.equal(
    (await post('manage/uploads', { keyword: 'a@example.org', visibility: 'public', kind: 'image' }, superuser)).total,
    1,
  )
  assert.equal((await post('manage/uploads', { keyword: '图', visibility: 'private' }, superuser)).total, 1)
  await t.test('personal and admin filters share inputs while preserving owner scope', async () => {
    for (const filter of [{ visibility: 'all' }, { kind: 'photos' }]) {
      await post('list', filter, alice, 400)
      await post('manage/uploads', filter, superuser, 400)
    }
    const filter = { kind: 'image', visibility: 'private' }
    assert.deepEqual((await post('list', filter, alice)).items, [])
    assert.equal((await post('list', filter, bob)).items[0].id, second)
    const all = await post('manage/uploads', filter, superuser)
    assert.equal(all.total, 1)
    assert.equal(all.items[0].mediaId, second)
  })
  assert.equal((await post('manage/access', { enabled: true }, superuser)).total, 2)
  assert.equal((await post('manage/access', { enabled: false }, superuser)).total, 1)
  assert.equal((await get('/control/media/manage/uploads', manager)).status, 403)
  assert.equal((await get('/media/manage/access', superuser)).status, 404)
  await post('manage/uploads', {}, manager, 403)
  await t.test(
    'personal grants never give a member control access or either role media management access',
    async () => {
      assert.equal((await get('/control/overview', alice)).status, 403)
      const denied = await get('/media/library', manager)
      assert.match(await denied.text(), /请联系超级管理员授权/u)
      await grant(adminId)
      await recommend(first, true, manager, 403)
      assert.equal((await post('access', {}, manager)).userId, adminId)
      assert.equal((await post('manage/access', { enabled: true }, superuser)).total, 3)
      for (const cookie of [alice, manager]) {
        for (const path of ['access', 'uploads']) {
          assert.equal((await get(`/control/media/manage/${path}`, cookie)).status, 403)
          await post(`manage/${path}`, {}, cookie, 403)
        }
        await post('manage/save', { userId: b, enabled: false }, cookie, 403)
      }
      assert.deepEqual((await post('list', {}, manager)).items, [])
      assert.equal((await get(file, manager)).status, 404)
      await post('items/read', { id: first }, manager, 404)
      await post('items/delete', { id: first }, manager, 404)
      await grant(adminId, false)
      await post('access', {}, manager, 403)
    },
  )
  await t.test('the same personal grant and public link survive a member becoming an administrator', async () => {
    await db.query('UPDATE users SET level=1 WHERE id=$1', [a])
    assert.equal((await get(file, alice)).status, 200)
    assert.equal((await get(share(reopened.shareId))).status, 200)
    await post('manage/access', {}, alice, 403)
  })
  await t.test('an ineligible owner and a missing link have the same public response', async () => {
    await db.query('UPDATE users SET forbidden=true WHERE id=$1', [a])
    assert.deepEqual((await featuredPhotos()).items, [])
    const blocked = await get(share(reopened.shareId))
    const missing = await get(share(randomUUID()))
    assert.equal(blocked.status, 404)
    assert.equal(missing.status, 404)
    assert.deepEqual(await blocked.json(), await missing.json())
    await db.query('UPDATE users SET forbidden=false WHERE id=$1', [a])
  })
  await grant(a, false)
  assert.deepEqual((await featuredPhotos()).items, [])
  assert.equal((await get(share(reopened.shareId))).status, 404)
  assert.equal((await get(file, alice)).status, 403)
  await grant(a)
  assert.equal((await get(share(reopened.shareId))).status, 404)
  assert.equal((await get(file, alice)).status, 200)
  await db.query('UPDATE users SET level=0 WHERE id=$1', [a])
  const video = execFileSync('ffmpeg', [
    '-loglevel',
    'error',
    '-f',
    'lavfi',
    '-i',
    'color=c=red:s=128x128:r=10:d=1',
    '-c:v',
    'libx264',
    '-movflags',
    'frag_keyframe+empty_moov',
    '-f',
    'mp4',
    'pipe:1',
  ])
  const movie = await upload(video, 'test.mp4', 'video/mp4', alice)
  const stream = `/-/media/items/stream?id=${movie}`
  for (let i = 0; i < 80; i++) {
    const { status } = await post('items/conversion', { id: movie }, alice)
    if (status === 'ready') break
    assert.notEqual(status, 'failed')
    await delay(150)
  }
  const res = await get(stream, alice)
  assert.equal(res.status, 200)
  const bytes = Buffer.from(await res.arrayBuffer())
  assert.ok(bytes.length > 100)
  for (const range of ['bytes=0-19', 'bytes=-20', 'bytes=20-']) {
    const part = await get(stream, alice, { range })
    assert.equal(part.status, 206)
    assert.deepEqual(
      Buffer.from(await part.arrayBuffer()),
      range === 'bytes=-20' ? bytes.subarray(-20) : range === 'bytes=20-' ? bytes.subarray(20) : bytes.subarray(0, 20),
    )
  }
  assert.equal((await get(stream, alice, { range: 'bytes=0-1,3-5' })).status, 400)
  const unsatisfied = await get(stream, alice, { range: 'bytes=999999-' })
  assert.equal(unsatisfied.status, 416)
  assert.equal(unsatisfied.headers.get('content-range'), `bytes */${bytes.length}`)
  assert.equal((await get(stream, bob, { range: 'bytes=999999-' })).status, 404)
  assert.equal((await get(stream, alice, { range: 'bytes=0-4' }, 'HEAD')).status, 206)
  assert.equal((await get(`/-/media/items/poster?id=${movie}`, alice)).status, 200)
  const link = share((await post('items/visibility', { id: movie, enabled: true }, alice)).shareId)
  assert.equal((await get(link, '', { range: 'bytes=0-4' })).status, 206)
  await recommend(movie, true)
  assert.deepEqual(await getHomePreview(micro, videos), { kind: 'gallery', format: 'video', items: [{ src: link }] })
  assert.deepEqual((await featuredPhotos()).items, [])
  assert.match(await homepage(), /精选视频/u)
  await t.test('GET and HEAD check access before revealing private metadata or parsing ranges', async () => {
    for (const [cookie, expected] of [
      ['', 401],
      [manager, 403],
      [bob, 404],
    ] as const) {
      for (const method of ['GET', 'HEAD']) {
        for (const id of [movie, randomUUID()]) {
          const denied = await get(`/-/media/items/stream?id=${id}`, cookie, { range: 'bytes=999999-' }, method)
          assert.equal(denied.status, expected)
          assert.match(denied.headers.get('cache-control') ?? '', /no-store/u)
          for (const header of ['etag', 'accept-ranges', 'content-range', 'content-disposition']) {
            assert.equal(denied.headers.get(header), null)
          }
          assert.notEqual(denied.headers.get('content-length'), String(bytes.length))
        }
      }
    }
    for (const [path, cookie] of [
      [stream, alice],
      [stream, superuser],
      [link, ''],
    ] as const) {
      const head = await get(path, cookie, { range: 'bytes=0-4' }, 'HEAD')
      assert.equal(head.status, 206)
      assert.equal(head.headers.get('accept-ranges'), 'bytes')
      assert.equal(head.headers.get('content-length'), '5')
      assert.equal(head.headers.get('content-range'), `bytes 0-4/${bytes.length}`)
      assert.equal(head.headers.get('etag'), `"${createHash('sha256').update(bytes).digest('hex')}"`)
      assert.equal(head.headers.get('x-content-type-options'), 'nosniff')
      assert.equal((await head.arrayBuffer()).byteLength, 0)
      const invalid = await get(path, cookie, { range: 'bytes=-0' }, 'HEAD')
      assert.equal(invalid.status, 416)
      assert.equal(invalid.headers.get('content-range'), `bytes */${bytes.length}`)
    }
    await post('items/retry', { id: movie }, superuser, 404)
    await post('items/cancel', { id: movie }, bob, 404)
    await post('items/conversion', { id: movie }, manager, 403)
  })
  const browser = await chromium.launch({ channel: 'chrome', headless: true })
  cleanup.defer(() => browser.close())
  const external = await browser.newPage()
  external.setDefaultTimeout(10000)
  const otherSite = createServer((_, response) => {
    response.setHeader('Content-Type', 'text/html')
    response.end('<main></main>')
  }).listen(0, '127.0.0.1')
  await once(otherSite, 'listening')
  cleanup.defer(() => {
    otherSite.close()
  })
  const address = otherSite.address()
  assert.ok(address && typeof address !== 'string')
  await external.goto(`http://localhost:${address.port}/`)
  async function loaded(url: string, kind: 'img' | 'video') {
    return external.evaluate(
      ({ url, kind }) =>
        new Promise<boolean>(resolve => {
          const element = document.createElement(kind)
          const finish = (ok: boolean) => {
            element.remove()
            resolve(ok)
          }
          element.onload = () => finish(true)
          element.onloadedmetadata = () => finish(true)
          element.onerror = () => finish(false)
          document.body.append(element)
          element.src = url
        }),
      { url: origin + url, kind },
    )
  }
  assert.ok(await loaded(link, 'video'))
  const embedded = share((await visibility(true)).shareId)
  assert.ok(await loaded(embedded, 'img'))
  await t.test('public galleries omit empty slots and wait for the visitor to start playback', async () => {
    const visitor = await browser.newPage({ viewport: { width: 390, height: 844 } })
    const requests: string[] = []
    visitor.on('request', request => requests.push(request.url()))
    try {
      await visitor.goto(origin, { waitUntil: 'networkidle' })
      const visible = visitor.locator('#main > div:visible')
      assert.equal(await visible.count(), 1)
      assert.equal(await visible.first().evaluate(element => getComputedStyle(element).paddingTop), '0px')
      const player = visitor.getByRole('region', { name: '精选视频' }).locator('video')
      assert.equal(await player.getAttribute('src'), link)
      assert.equal(await player.getAttribute('preload'), 'none')
      assert.ok(!requests.includes(origin + link))
      await recommend(first, true)
      await visitor.reload({ waitUntil: 'networkidle' })
      assert.equal(await visible.count(), 2)
      assert.equal(await visitor.getByRole('region', { name: '精选图片' }).locator('img').getAttribute('src'), embedded)
      assert.equal(await visible.last().evaluate(element => getComputedStyle(element).borderTopWidth), '1px')
      assert.ok(!requests.includes(origin + link))
    } finally {
      await visitor.close()
    }
  })
  await t.test('the home canvas and preview dialog show the same public photos and videos as the homepage', async t => {
    const editor = await browser.newPage()
    t.after(() => editor.close())
    await editor.context().setExtraHTTPHeaders({ cookie: superuser })
    await editor.goto(`${origin}/control/overview`, { waitUntil: 'networkidle' })
    const canvas = editor.getByRole('region', { name: '首页画布' })
    const dialog = editor.getByRole('dialog', { name: '首页预览' })
    for (const scope of [canvas, dialog]) {
      if (scope === dialog) await editor.getByRole('button', { name: '预览', exact: true }).click()
      const photo = scope.getByRole('region', { name: '精选图片' }).locator('img')
      const video = scope.getByRole('region', { name: '精选视频' }).locator('video')
      assert.equal(await photo.getAttribute('src'), embedded)
      assert.equal(await video.getAttribute('src'), link)
      assert.equal(await video.getAttribute('preload'), 'none')
      assert.doesNotMatch((await scope.textContent()) ?? '', /图\.png|test\.mp4|a@example\.org/u)
    }
  })
  await visibility(false)
  // Start a new document so a browser-decoded image cannot satisfy the test without a network request.
  await external.reload()
  assert.equal(await loaded(embedded, 'img'), false)
  await external.context().setExtraHTTPHeaders({ cookie: alice })
  assert.equal(await loaded(`/-/media/items/image?id=${first}`, 'img'), false)
  await external.close()
  await t.test(
    'the admin video preview uses the playback copy and offers a retry without conversion controls',
    async () => {
      const viewer = await browser.newPage()
      try {
        await viewer.context().setExtraHTTPHeaders({ cookie: superuser })
        await viewer.goto(`${origin}/control/media/manage/uploads`, { waitUntil: 'networkidle' })
        const covers = viewer.locator('[data-slot="card"] img[src*="/-/media/"]')
        await covers.nth(1).waitFor({ timeout: 8000 })
        assert.equal(await covers.first().getAttribute('loading'), 'eager')
        assert.equal(await covers.first().getAttribute('fetchpriority'), 'high')
        assert.equal(await covers.nth(1).getAttribute('loading'), 'lazy')
        assert.equal(await viewer.locator('video').count(), 0)
        await viewer.getByRole('button', { name: '查看 test.mp4' }).click()
        const detail = viewer.getByRole('dialog', { name: '上传详情' })
        const preview = detail.locator('video')
        await preview.waitFor({ timeout: 5000 })
        assert.equal(await preview.getAttribute('src'), stream)
        assert.equal(await preview.getAttribute('preload'), 'metadata')
        assert.equal(await detail.getByRole('button', { name: /转换/u }).count(), 0)
        await preview.dispatchEvent('error')
        await detail.getByRole('alert').getByRole('button', { name: '重试' }).click({ timeout: 2000 })
        assert.equal(await preview.getAttribute('aria-label'), 'test.mp4')
        await viewer.waitForFunction(() => (document.querySelector('video')?.readyState ?? 0) >= 1, null, {
          timeout: 5000,
        })
        const playing = await preview.elementHandle()
        const poster = await preview.getAttribute('poster')
        await playing.evaluate((video: HTMLVideoElement) => video.play())
        await viewer.keyboard.press('Escape')
        await detail.waitFor({ state: 'detached' })
        assert.ok(await playing.evaluate((video: HTMLVideoElement) => video.paused && !video.hasAttribute('src')))
        // Chrome finishes resetting the network state after the player leaves the DOM.
        await viewer.waitForFunction(
          video =>
            video instanceof HTMLVideoElement && video.networkState === video.NETWORK_EMPTY && !video.buffered.length,
          playing,
          { timeout: 2000 },
        )
        assert.equal(poster, `/-/media/items/poster?id=${movie}`)
      } finally {
        await viewer.close()
      }
    },
  )
  await t.test('the video panel reads duration from the current player and clears it on switching files', async () => {
    const viewer = await browser.newPage({ viewport: { width: 390, height: 844 } })
    viewer.setDefaultTimeout(5000)
    try {
      await viewer.context().setExtraHTTPHeaders({ cookie: alice })
      await viewer.goto(`${origin}/media/library`, { waitUntil: 'networkidle' })
      assert.equal(await viewer.locator('a[href*="/media/watch"]').count(), 0)
      await viewer.getByRole('button', { name: 'test.mp4', exact: true }).click()
      const specs = viewer.getByRole('region', { name: '文件信息' })
      await specs.getByText('视频时长').waitFor()
      await specs.getByText('00:01', { exact: true }).waitFor()
      await viewer.getByRole('button', { name: '图.png', exact: true }).click()
      await specs.getByText('4 × 3', { exact: true }).waitFor()
      assert.equal(await specs.getByText('视频时长').count(), 0)
    } finally {
      await viewer.close()
    }
  })
  await post('items/delete', { id: movie }, alice)
  assert.deepEqual((await getHomePreview(micro, videos)).items, [])
  assert.equal((await get(link)).status, 404)
  assert.equal((await get(stream, alice)).status, 404)
  // A real PNG exceeding the legacy in-memory download limit, sent through the Gateway in bounded chunks.
  const size = 3400
  const large = await sharp(randomBytes(size * size * 3), { raw: { width: size, height: size, channels: 3 } })
    .png({ compressionLevel: 0 })
    .toBuffer()
  assert.ok(large.length > 32 * 1024 * 1024)
  const hash = createHash('sha256').update(large).digest('hex')
  const { id: uploadId } = await post(
    'uploads/create',
    { expectedUserId: a, filename: 'wide.png', mediaType: 'image/png', size: large.length, contentSha256: hash },
    alice,
  )
  for (let offset = 0; offset < large.length; offset += 8 * 1024 * 1024) {
    const piece = large.subarray(offset, offset + 8 * 1024 * 1024)
    const data = new FormData()
    data.append('id', uploadId)
    data.append('sha256', createHash('sha256').update(piece).digest('hex'))
    data.append('offset', String(offset))
    data.append('file', new Blob([new Uint8Array(piece)]), 'part')
    const response = await fetch(`${origin}/-/media/uploads/chunk`, {
      method: 'POST',
      headers: { cookie: alice, origin, 'sec-fetch-site': 'same-origin' },
      body: data,
    })
    assert.equal(response.status, 200)
    assert.equal((await response.json()).data.offset, offset + piece.length)
  }
  const { id: largeId } = await post('uploads/complete', { id: uploadId, sha256: hash }, alice)
  const original = `/-/media/items/download?id=${largeId}`
  await t.test('large originals use bounded 128 KiB reads', async () => {
    const { bytes } = await app.ctx.models.mediaLibrary.content(
      { id: largeId, kind: 'download', head: false },
      { caller: { userId: a, level: 0 } },
    )
    let count = 0
    let transferred = 0
    for await (const chunk of bytes) {
      count++
      transferred += chunk.length
      assert.ok(chunk.length <= 128 * 1024)
    }
    assert.equal(transferred, large.length)
    assert.ok(count <= Math.ceil(large.length / (128 * 1024)))
  })
  const early = await get(original, alice)
  assert.equal(early.status, 200)
  await early.body?.cancel()
  const download = await get(original, alice)
  assert.equal(Number(download.headers.get('content-length')), large.length)
  const copy = createHash('sha256')
  const reader = download.body?.getReader()
  assert.ok(reader)
  for (;;) {
    const { value, done } = await reader.read()
    if (done) break
    copy.update(value)
  }
  assert.equal(copy.digest('hex'), hash)
  await post('items/delete', { id: largeId }, alice)
  const page = await browser.newPage()
  page.setDefaultTimeout(8000)
  const errors: string[] = []
  page.on('pageerror', err => errors.push(err.message))
  await page.goto(origin, { waitUntil: 'networkidle' })
  const mediaLink = page.locator('#home-navigation').getByRole('link', { name: '媒体', exact: true })
  assert.equal(await mediaLink.count(), 1)
  assert.equal(await mediaLink.getAttribute('href'), '/media/library')
  await mediaLink.click()
  await page.locator('#login-email').waitFor()
  await page.context().clearCookies()
  async function visit(path: string, cookie: string) {
    await page.context().setExtraHTTPHeaders({ cookie })
    const response = await page.goto(origin + path, { waitUntil: 'networkidle' })
    assert.equal(response?.status(), 200, path)
    assert.match(response?.headers()['cache-control'] ?? '', /no-store/u)
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), path)
  }
  const click = async (name: string) => page.getByRole('button', { name, exact: true }).first().click()
  const toolbar = page.getByRole('navigation', { name: '个人媒体' })
  const site = page.getByRole('navigation', { name: '站点导航' })
  await t.test('the shared site header and compact media toolbar stay separate on desktop and mobile', async () => {
    await visit('/media/library', alice)
    assert.equal(await site.count(), 1)
    assert.equal(await site.getByRole('link', { name: '后台' }).getAttribute('href'), '/control/overview')
    assert.equal(await site.locator('[aria-current=page]').getAttribute('href'), '/media/library')
    assert.equal(await page.locator('main#main').count(), 1)
    assert.deepEqual(
      await toolbar.getByRole('link').evaluateAll(links => links.map(link => link.getAttribute('href'))),
      ['/media/library', '/media/photos', '/media/videos', '/media/tags'],
    )
    const active = toolbar.locator('[aria-current=page]')
    assert.match((await active.textContent()) ?? '', /媒体库\d+/u)
    const upload = page.getByRole('link', { name: '上传', exact: true })
    const filter = page.getByRole('radiogroup', { name: '文件可见性' })
    const center = (item: Locator) =>
      item.evaluate(el => {
        const rect = el.getBoundingClientRect()
        return rect.y + rect.height / 2
      })
    assert.ok(Math.abs((await center(upload)) - (await center(filter))) < 2)
    assert.ok(Math.abs((await center(upload)) - (await center(toolbar))) < 2)
    await toolbar.getByRole('link', { name: '图片' }).click()
    await page.waitForURL('**/media/photos')
    await page.getByRole('heading', { name: '我的图片' }).waitFor()
    assert.equal(await active.getAttribute('href'), '/media/photos')
    assert.equal(await site.locator('[aria-current=page]').getAttribute('href'), '/media/library')
    for (const width of [320, 390, 768, 940]) {
      await page.setViewportSize({ width, height: 844 })
      assert.ok(Math.abs((await center(upload)) - (await center(toolbar))) < 2)
      assert.ok((await center(filter)) > (await center(upload)))
      assert.ok(Math.abs((await center(filter)) - (await center(page.getByRole('combobox')))) < 2)
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    }
    await page.setViewportSize({ width: 390, height: 844 })
    await click('导航菜单')
    assert.equal(await page.getByRole('menuitem', { name: '媒体' }).getAttribute('aria-current'), 'page')
    await page.keyboard.press('Escape')
    await click('账户菜单')
    assert.equal(await page.getByRole('menuitem', { name: '全部上传' }).count(), 0)
    await page.keyboard.press('Escape')
    await visit('/media/library', superuser)
    await click('账户菜单')
    const uploads = page.getByRole('menuitem', { name: '全部上传' })
    assert.equal(await uploads.getAttribute('href'), '/control/media/manage/uploads')
    await page.keyboard.press('Escape')
    await page.setViewportSize({ width: 1280, height: 720 })
  })
  // A failed preview must recheck the account and both the stage and thumbnail must recover.
  let accessChecks = 0
  page.on('request', r => {
    if (r.url() === `${origin}/-/media/access`) accessChecks++
  })
  const asset = `${origin}/-/media/items/image?id=${first}`
  const { resolve: release, promise: hold } = deferred()
  await page.route(asset, async route => {
    await hold
    await route.fulfill({ status: 503, body: '' })
  })
  await page.context().setExtraHTTPHeaders({ cookie: alice })
  const initial = await page.goto(`${origin}/media/library`, { waitUntil: 'domcontentloaded' })
  assert.equal(initial?.status(), 200)
  assert.match(initial?.headers()['cache-control'] ?? '', /no-store/u)
  // The preview request is intentionally stalled. Wait for the filters to become keyboard accessible.
  const visibilityGroup = page.getByRole('radiogroup', { name: '文件可见性' })
  await visibilityGroup.and(page.locator('[tabindex="0"]')).waitFor()
  await t.test('the public and admin entries deliver each media stylesheet only once', async () => {
    const [count, unique] = await page.evaluate(() => {
      const sheets = Array.from(document.styleSheets)
        .filter(sheet => sheet.href?.includes('/-/rsc/assets/media/'))
        .map(sheet => Array.from(sheet.cssRules, rule => rule.cssText).join('\n'))
      return [sheets.length, new Set(sheets).size]
    })
    assert.ok(count > 0)
    assert.equal(count, unique)
  })
  await t.test('the main photo takes priority over the thumbnail strip', async () => {
    const main = page.getByRole('img', { name: '图.png' })
    assert.equal(await main.getAttribute('fetchpriority'), 'high')
    assert.equal(await main.getAttribute('decoding'), 'async')
    assert.equal(
      await page.getByRole('button', { name: '图.png', exact: true }).locator('img').getAttribute('loading'),
      'lazy',
    )
  })
  const panel = page.getByRole('region', { name: '文件信息' })
  const scope = page.getByRole('button', { name: /^可见性/u })
  const menuItem = (name: string) => page.getByRole('menuitem', { name, exact: true })
  await t.test('file controls and collapsible metadata stay inline while the photo loads', async () => {
    assert.equal(await page.getByRole('link', { name: '独立详情' }).count(), 0)
    assert.equal(await page.getByRole('button', { name: '详情', exact: true }).count(), 0)
    assert.deepEqual(await panel.locator('dt').allTextContents(), ['文件格式', '图片尺寸', '文件大小', '上传时间'])
    assert.ok(await panel.getByText('4 × 3').isVisible())
    const toggle = panel.getByRole('button', { name: '展开或收起资料' })
    assert.equal(await toggle.getAttribute('aria-expanded'), 'true')
    await toggle.click()
    await panel.locator('dl').waitFor({ state: 'hidden' })
    assert.equal(await toggle.getAttribute('aria-expanded'), 'false')
    assert.equal(await panel.getByRole('link', { name: '下载原件' }).getAttribute('href'), file)
    await toggle.press('Enter')
    await panel.locator('dl').waitFor()
    await click('更多操作')
    assert.equal(await menuItem('获取外链').count(), 0)
    await menuItem('删除文件').click()
    assert.ok(await page.getByRole('alertdialog').isVisible())
    await click('取消')
    await panel.locator('button[aria-label="更多操作"]:focus').waitFor()
  })
  const before = accessChecks
  release()
  await page.getByRole('button', { name: '重试', exact: true }).first().waitFor()
  assert.ok(await page.getByRole('alert').getByRole('button', { name: '重试' }).isVisible())
  await page.waitForLoadState('networkidle')
  assert.ok(accessChecks > before)
  await page.unroute(asset)
  await click('重试')
  const tile = page.getByRole('button', { name: '图.png', exact: true })
  await tile.click()
  await tile.locator('img').waitFor()
  assert.equal(await tile.getAttribute('data-slot'), 'toggle')
  assert.equal(await tile.getAttribute('aria-pressed'), 'true')
  await page.getByText('图.png', { exact: true }).first().waitFor()
  await scope.click()
  assert.equal(await menuItem('获取外链').count(), 0)
  await menuItem('设为公开').click()
  assert.equal(await page.getByRole('alertdialog').getAttribute('data-ui-theme'), 'site')
  assert.match((await page.getByRole('alertdialog').textContent()) ?? '', /超级管理员.*推荐.*首页/u)
  assert.equal(await page.getByRole('switch', { name: /推荐/u }).count(), 0)
  await click('确认公开')
  await page.getByLabel('文件地址').waitFor()
  assert.equal(await page.locator('[data-slot="field"]').getByLabel('文件地址').isEditable(), false)
  assert.equal(
    await page.getByRole('link', { name: '打开外链' }).getAttribute('href'),
    await page.getByLabel('文件地址').inputValue(),
  )
  await page.evaluate(() => {
    navigator.clipboard.writeText = async () => {
      throw new DOMException('Clipboard access denied', 'NotAllowedError')
    }
  })
  await click('复制外链')
  await page.getByText('请手动复制已选中的链接').waitFor()
  assert.ok(
    await page
      .getByLabel('文件地址')
      .evaluate((el: HTMLTextAreaElement) => el.selectionStart === 0 && el.selectionEnd === el.value.length),
  )
  await page.keyboard.press('Escape')
  await scope.click()
  await menuItem('获取外链').click()
  await page.getByLabel('文件地址').waitFor()
  await page.keyboard.press('Escape')
  await scope.click()
  await menuItem('改为私密').click()
  await click('确认改为私密')
  await click('更多操作')
  await menuItem('编辑标签').click()
  const tagInput = page.getByLabel('输入标签')
  await tagInput.fill(Array.from({ length: 21 }, (_, index) => index).join(','))
  await click('保存')
  await page.getByRole('alert').filter({ hasText: '每个文件最多 20 个标签' }).waitFor()
  assert.equal(await tagInput.getAttribute('aria-invalid'), 'true')
  await t.test('tag suggestions and selected chips use the same normalized names as the library', async () => {
    await tagInput.fill('Ａ, a,猫')
    await tagInput.press('Enter')
    assert.equal(await page.getByRole('button', { name: /^移除 /u }).count(), 2)
  })
  await tagInput.fill('浏览器测试')
  await click('保存')
  await page.getByText('# 浏览器测试', { exact: true }).first().waitFor()
  await t.test('closing the tag editor returns focus to its actual opener', async () => {
    await panel.locator('button[aria-label="更多操作"]:focus').waitFor()
    const add = panel.getByRole('button', { name: '编辑标签' })
    await add.press('Enter')
    await tagInput.waitFor()
    await page.keyboard.press('Escape')
    await tagInput.waitFor({ state: 'hidden' })
    await add.and(page.locator(':focus')).waitFor()
  })
  const photo = page.getByRole('img', { name: '图.png' })
  const bounds = await photo.boundingBox()
  assert.ok(bounds)
  await page.mouse.click(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2)
  const zoom = page.getByRole('group', { name: '缩放图片' })
  assert.ok(await zoom.getByRole('button', { name: '缩小' }).isDisabled())
  await click('放大')
  await click('关闭预览')
  await t.test('closing the photo preview restores focus to the current photo', async () => {
    await page.getByRole('button', { name: '放大预览 图.png' }).and(page.locator(':focus')).waitFor()
  })
  await visit('/media/tags', alice)
  assert.equal(await toolbar.locator('[aria-current=page]').getAttribute('href'), '/media/tags')
  const album = page.getByRole('link', { name: /浏览器测试/u })
  await album.locator('img').waitFor()
  assert.equal(await album.locator('img').getAttribute('src'), `/-/media/items/image?id=${first}`)
  await t.test('tag links stay transparent on hover and retain keyboard focus feedback', async () => {
    await album.hover()
    const background = await album.evaluate(async element => {
      await Promise.all(element.getAnimations().map(animation => animation.finished))
      return getComputedStyle(element).backgroundColor
    })
    assert.equal(background, 'rgba(0, 0, 0, 0)')
    await album.focus()
    await page.keyboard.press('Shift+Tab')
    await page.keyboard.press('Tab')
    assert.ok(
      await album.evaluate(
        element => element.matches(':focus-visible') && getComputedStyle(element).boxShadow !== 'none',
      ),
    )
  })
  await visit('/media/upload', alice)
  assert.equal(await toolbar.getByRole('link').count(), 4)
  assert.equal(await toolbar.locator('[aria-current=page]').count(), 0)
  assert.equal(await page.getByRole('link', { name: '上传', exact: true }).count(), 0)
  await page.locator('[data-slot="empty"]').getByText('还没有上传任务').waitFor()
  const picker = page.getByLabel('选择上传文件')
  assert.equal(await picker.getAttribute('data-slot'), 'input')
  await picker.setInputFiles({ name: '空.png', mimeType: 'image/png', buffer: Buffer.alloc(0) })
  const job = page.getByRole('listitem').filter({ hasText: '空.png' })
  await job.getByRole('alert').waitFor()
  const progress = job.getByRole('progressbar', { name: '空.png' })
  assert.equal(await progress.getAttribute('aria-valuenow'), '0')
  await job.getByRole('button', { name: '移除任务' }).click()
  await t.test('invalid file names are rejected before hashing or creating a remote upload', async () => {
    await picker.evaluate((element: HTMLInputElement) => {
      const data = new DataTransfer()
      data.items.add(new File(['content'], 'bad\nname.png', { type: 'image/png' }))
      element.files = data.files
      element.dispatchEvent(new Event('change', { bubbles: true }))
    })
    const alert = page.getByRole('listitem').getByRole('alert')
    await alert.waitFor()
    const message = await alert.textContent()
    await click('移除任务')
    assert.match(message ?? '', /文件名/u)
  })
  // Removing a file during create must also discard the eventual server task.
  const { resolve: deliver, promise: pending } = deferred()
  const created = page.waitForRequest('**/-/media/uploads/create')
  await page.route(
    '**/-/media/uploads/create',
    async route => {
      await pending
      await route.continue()
    },
    { times: 1 },
  )
  await picker.setInputFiles({
    name: '中途移除.png',
    mimeType: 'image/png',
    buffer: await sharp(image).grayscale().png().toBuffer(),
  })
  await created
  await click('移除任务')
  await page.getByRole('alertdialog').waitFor()
  await page.getByRole('alertdialog').getByRole('button', { name: '移除任务' }).click()
  deliver()
  await page.getByText('还没有上传任务').waitFor()
  assert.deepEqual(await post('uploads/list', {}, alice), [])
  await t.test('cancelling removal resumes the active job without starting a second upload', async () => {
    const release = deferred()
    const creating = page.waitForRequest('**/-/media/uploads/create')
    await page.route(
      '**/-/media/uploads/create',
      async route => {
        await release.promise
        await route.continue()
      },
      { times: 1 },
    )
    await picker.setInputFiles({
      name: '保留.png',
      mimeType: 'image/png',
      buffer: await sharp(image).grayscale().png().toBuffer(),
    })
    await creating
    await click('移除任务')
    await page.getByRole('alertdialog').getByRole('button', { name: '取消' }).click()
    release.resolve()
    await page.waitForFunction(
      () => location.pathname === '/media/library' || document.body.textContent?.includes('已暂停'),
    )
    assert.equal(page.url(), `${origin}/media/library`)
    const uploads = await post('manage/uploads', { keyword: '保留.png' }, superuser)
    assert.equal(uploads.total, 1)
    assert.equal(uploads.items[0].status, 'ready')
    await visit('/media/upload', alice)
  })
  let firstAttempt = true
  await page.route('**/-/media/uploads/chunk', async route => {
    if (firstAttempt) {
      firstAttempt = false
      await route.fulfill({ status: 413, body: 'too large' })
    } else await route.continue()
  })
  await picker.setInputFiles({
    name: '实际上传.png',
    mimeType: 'image/png',
    buffer: await sharp(image).negate().png().toBuffer(),
  })
  await page.getByText('实际上传.png', { exact: true }).first().waitFor({ timeout: 15000 })
  await page.waitForURL(`${origin}/media/library`, { waitUntil: 'networkidle' })
  await scope.waitFor()
  assert.match((await scope.textContent()) ?? '', /私密/u)
  assert.equal(firstAttempt, false)
  await click('编辑标签')
  const editor = page.getByRole('dialog')
  await editor.getByRole('button', { name: '保存' }).focus()
  await page.keyboard.press('ArrowRight')
  await page.waitForTimeout(100)
  assert.ok(await editor.isVisible())
  async function holdAccessCheck() {
    const identity = deferred()
    await page.route(
      '**/-/media/access',
      async route => {
        await identity.promise
        await route.continue()
      },
      { times: 1 },
    )
    return identity.resolve
  }
  async function checkVisibleOnReturn(...elements: Locator[]) {
    const release = await holdAccessCheck()
    const before = accessChecks
    const checking = page.waitForRequest('**/-/media/access')
    const checked = page.waitForResponse('**/-/media/access')
    await page.evaluate(() => {
      window.dispatchEvent(new Event('blur'))
      document.dispatchEvent(new Event('visibilitychange'))
      window.dispatchEvent(new Event('focus'))
    })
    await checking
    try {
      for (const element of elements) assert.ok(await element.isVisible(), String(element))
    } finally {
      release()
      await (await checked).finished()
      await page.waitForLoadState('networkidle')
    }
    assert.equal(accessChecks - before, 1)
    for (const element of elements) assert.ok(await element.isVisible(), String(element))
  }
  await t.test('returning to the library keeps the current frame and dialog during one permission check', async () => {
    await checkVisibleOnReturn(page.locator('header'), page.locator('main'), editor)
  })
  await t.test('a switched account drops the previous dialog and pending edits before navigation', async () => {
    const release = await holdAccessCheck()
    await page.context().setExtraHTTPHeaders({ cookie: bob })
    let saves = 0
    await page.route('**/-/media/items/tags', route => {
      saves++
      return route.continue()
    })
    const checking = page.waitForRequest('**/-/media/access')
    const loading = page.waitForEvent('framenavigated', frame => frame === page.mainFrame())
    await page.evaluate(() => {
      window.addEventListener('beforeunload', () => {
        sessionStorage.setItem('stale-elements', String(document.querySelectorAll('main, [role=dialog]').length))
      })
      window.dispatchEvent(new Event('focus'))
    })
    await checking
    const visible = await editor.isVisible()
    if (visible) await editor.getByRole('button', { name: '保存' }).click()
    release()
    await loading
    await page.unroute('**/-/media/items/tags')
    const stale = await page.evaluate(() => sessionStorage.getItem('stale-elements'))
    assert.ok(visible)
    assert.equal(saves, 0)
    assert.equal(stale, '0')
  })
  await page.getByText('实际上传.png', { exact: true }).first().waitFor({ state: 'detached' })
  await page.getByText('图.png', { exact: true }).first().waitFor()
  await page.waitForLoadState('networkidle')
  await visit('/media/library', alice)
  await t.test('a temporary authorization outage hides the previous account and offers a manual retry', async () => {
    await page.route(
      '**/-/media/access',
      route => route.fulfill({ status: 503, json: { error: '暂时无法验证身份' } }),
      { times: 1 },
    )
    await page.evaluate(() => window.dispatchEvent(new Event('focus')))
    const failure = page.getByRole('alert').filter({ hasText: '暂时无法验证身份' })
    await failure.waitFor({ timeout: 2500 })
    assert.equal(await page.locator('main, [role=dialog]').count(), 0)
    await failure.getByRole('button', { name: '重试' }).click()
    await page.getByRole('heading', { name: '我的媒体' }).waitFor()
    await page.waitForLoadState('networkidle')
  })
  await click('账户菜单')
  const profile = page.getByRole('menuitem', { name: '修改个人信息' })
  assert.equal(await profile.getAttribute('href'), '/user-center/profile')
  assert.equal(await page.getByRole('menu').getAttribute('data-ui-theme'), 'control')
  await page.keyboard.press('Escape')
  const all = visibilityGroup.getByRole('radio', { name: '全部' })
  await all.focus()
  await page.keyboard.press('ArrowRight')
  const privateFilter = visibilityGroup.getByRole('radio', { name: '私密' })
  await privateFilter.and(page.locator(':focus')).waitFor()
  assert.ok(await page.getByRole('button', { name: '放大预览 实际上传.png' }).isVisible())
  await page.keyboard.press('Space')
  assert.ok(await privateFilter.isChecked())
  await page.getByRole('button', { name: '放大预览 实际上传.png' }).waitFor()
  await tile.click()
  await page.getByRole('button', { name: '放大预览 图.png' }).waitFor()
  assert.equal(await tile.getAttribute('aria-pressed'), 'true')
  assert.equal(
    await page.getByRole('button', { name: '实际上传.png', exact: true }).getAttribute('aria-pressed'),
    'false',
  )
  await t.test('load more retries a failed next page without dropping the first page', async () => {
    const { items } = await post('list', {}, alice)
    const list = '**/-/media/list'
    let attempts = 0
    await page.route(list, route => {
      if (!route.request().postDataJSON().cursor)
        return route.fulfill({ json: { data: { items: items.slice(0, 1), nextCursor: 'next' } } })
      attempts++
      if (attempts === 1) return route.fulfill({ status: 503, json: { error: '分页请求失败' } })
      return route.fulfill({ json: { data: { items: items.slice(1), nextCursor: null } } })
    })
    try {
      await all.click()
      await page.getByText('分页请求失败').waitFor()
      assert.equal(attempts, 1)
      await click('加载更多')
      await tile.waitFor()
      assert.equal(attempts, 2)
      assert.equal(
        await page.getByRole('button', { name: '实际上传.png', exact: true }).getAttribute('aria-pressed'),
        'true',
      )
      assert.equal(await page.getByText('分页请求失败').count(), 0)
    } finally {
      await page.unroute(list)
    }
  })
  await visibilityGroup.getByRole('radio', { name: '公开' }).click()
  await page.locator('[data-slot="empty"]').getByText('没有符合筛选条件的文件').waitFor()
  await click('显示全部')
  await page.getByRole('button', { name: '放大预览 实际上传.png' }).waitFor()
  await page.getByRole('combobox', { name: '标签' }).click()
  assert.equal(await page.getByRole('listbox').getAttribute('data-ui-theme'), 'site')
  await page.getByRole('option', { name: '浏览器测试' }).click()
  await page.waitForURL('**/media/tags?id=*')
  await page.getByRole('button', { name: '放大预览 图.png' }).waitFor()
  await t.test('an empty visibility subset does not discard a tag still used by other files', async () => {
    const tagged = await post('manage/uploads', { keyword: '实际上传.png' }, superuser)
    const id = tagged.items[0].mediaId
    await post('items/tags', { id, names: ['浏览器测试'] }, alice)
    await post('items/visibility', { id, enabled: true }, alice)
    const target = page.url()
    try {
      await page.reload({ waitUntil: 'networkidle' })
      await visibilityGroup.getByRole('radio', { name: '公开' }).click()
      await page.getByRole('button', { name: '放大预览 实际上传.png' }).waitFor()
      await click('编辑标签')
      await click('移除 浏览器测试')
      await click('保存')
      await page
        .getByText('没有符合筛选条件的文件')
        .or(page.getByRole('heading', { name: '我的标签' }))
        .waitFor()
      assert.equal(page.url(), target)
      await click('显示全部')
      await page.getByRole('button', { name: '放大预览 图.png' }).waitFor()
    } finally {
      await post('items/visibility', { id, enabled: false }, alice)
      await post('items/tags', { id, names: [] }, alice)
    }
  })
  await page.setViewportSize({ width: 390, height: 844 })
  await page.waitForTimeout(100)
  assert.ok(await page.evaluate(() => document.body.scrollWidth <= window.innerWidth))
  await visit('/control/media/manage/access', superuser)
  const content = page.locator('#control-content')
  assert.equal(await content.getByRole('link', { name: '全部上传' }).count(), 0)
  await page.getByText('a@example.org', { exact: true }).first().waitFor()
  const search = page.locator('[data-slot="input-group"]').getByRole('searchbox', { name: '搜索' })
  await t.test('returning to the grant table keeps user permissions visible', async () => {
    await checkVisibleOnReturn(content, search, content.getByRole('table'))
  })
  await t.test('a super admin can find and enable an administrator in the grant table', async () => {
    assert.equal(await content.getByRole('columnheader', { name: '用户', exact: true }).count(), 1)
    await search.fill('admin@example.org')
    await content.getByRole('row').filter({ hasText: 'a@example.org' }).waitFor({ state: 'hidden' })
    await content.getByRole('switch', { name: '开通权限 · admin@example.org' }).click()
    await click('确认开通')
    await content.getByRole('switch', { name: '撤销授权 · admin@example.org' }).waitFor()
  })
  await search.fill('nobody')
  await page.locator('[data-slot="empty"]').getByText('没有匹配的记录').waitFor()
  await click('清空筛选')
  await page.getByRole('switch', { name: '撤销授权 · a@example.org' }).click()
  assert.equal(await page.getByRole('alertdialog').getAttribute('data-ui-theme'), 'control')
  await click('确认撤销')
  await page.getByRole('switch', { name: '开通权限 · a@example.org' }).waitFor()
  await page.context().setExtraHTTPHeaders({ cookie: alice })
  const denied = await page.goto(`${origin}/media/library`)
  assert.equal(denied?.status(), 403)
  await page.getByRole('heading', { name: '你没有媒体访问权限' }).waitFor()
  assert.ok(await site.isVisible())
  assert.equal(await toolbar.count(), 0)
  assert.ok(await page.getByRole('button', { name: '账户菜单' }).isVisible())
  assert.ok(await page.locator('main [data-slot="empty"] [data-slot="avatar"]').isVisible())
  assert.equal(await page.locator('img,video,[download]').count(), 0)
  const operator = await browser.newPage()
  await operator.context().setExtraHTTPHeaders({ cookie: superuser })
  await operator.goto(`${origin}/control/media/manage/access`, { waitUntil: 'networkidle' })
  await operator.getByRole('switch', { name: '开通权限 · a@example.org' }).click()
  await operator.getByRole('button', { name: '确认开通' }).click()
  await operator.getByRole('switch', { name: '撤销授权 · a@example.org' }).waitFor()
  const restored = page.waitForResponse('**/-/media/access')
  await click('重新检查权限')
  await page.getByRole('heading', { name: '我的媒体' }).waitFor()
  assert.equal((await (await restored).json()).data.userId, a)
  const publicUrl = origin + share((await visibility(true)).shareId)
  await visit('/control/media/manage/uploads', superuser)
  assert.equal(await content.getByRole('link', { name: '用户授权' }).count(), 0)
  await page.getByText('图.png', { exact: true }).first().waitFor()
  await page.getByRole('combobox', { name: '文件类型' }).click()
  assert.equal(await page.getByRole('listbox').getAttribute('data-ui-theme'), 'control')
  await page.getByRole('option', { name: '图片', exact: true }).click()
  const card = page.locator('[data-slot="card"]').filter({ hasText: '实际上传.png' })
  await card.getByRole('button', { name: '查看 实际上传.png' }).waitFor()
  await card.click({ position: { x: 32, y: 32 } })
  const detail = page.getByRole('dialog', { name: '上传详情' })
  await detail.getByText('私密', { exact: true }).waitFor()
  assert.equal(await detail.getAttribute('data-ui-theme'), 'control')
  await t.test('returning to all uploads keeps the list and private preview visible', async () => {
    await checkVisibleOnReturn(content, detail, detail.getByRole('img', { name: '实际上传.png' }))
  })
  await t.test('a failed admin image preview can retry without losing access to the original', async () => {
    const photo = detail.getByRole('img', { name: '实际上传.png' })
    await photo.dispatchEvent('error')
    await detail.getByRole('link', { name: '下载原件' }).waitFor()
    await detail.getByRole('alert').getByRole('button', { name: '重试' }).click({ timeout: 2000 })
    await photo.waitFor()
    assert.ok(
      await photo.evaluate(async (el: HTMLImageElement) => {
        await el.decode()
        return el.naturalWidth > 0
      }),
    )
  })
  const url = detail.getByLabel('文件地址')
  const feature = detail.getByRole('switch', { name: '推荐到首页' })
  assert.equal(await feature.count(), 1)
  assert.equal(await feature.isDisabled(), true)
  const copyButton = detail.getByRole('button', { name: '复制', exact: true })
  assert.equal(await url.count(), 0)
  assert.equal(await copyButton.count(), 0)
  await page.keyboard.press('Escape')
  const publicCard = page.locator('[data-slot="card"]').filter({ hasText: '公开' })
  await publicCard.getByRole('button', { name: '查看 图.png' }).click()
  await url.waitFor()
  assert.equal(await feature.isChecked(), false)
  await feature.click()
  await feature.and(page.locator('[aria-checked=true]:enabled')).waitFor()
  assert.equal(await url.inputValue(), publicUrl)
  assert.equal(await url.isEditable(), false)
  assert.ok(await detail.evaluate(el => el.scrollWidth <= el.clientWidth))
  assert.ok(await url.evaluate(el => el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight))
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.evaluate(() => {
    navigator.clipboard.writeText = async text => {
      document.body.dataset.copied = text
    }
  })
  await copyButton.click()
  await detail.getByText('已复制外链').waitFor()
  assert.equal(await page.locator('body').getAttribute('data-copied'), publicUrl)
  await page.keyboard.press('Escape')
  await visibility(false)
  await publicCard.getByRole('button', { name: '查看 图.png' }).click()
  await detail.getByText('私密', { exact: true }).waitFor()
  assert.equal(await feature.isChecked(), false)
  assert.equal(await feature.isDisabled(), true)
  assert.equal(await url.count(), 0)
  assert.equal(await copyButton.count(), 0)
  await t.test('returning to a super-admin tab as a granted administrator removes cross-owner details', async () => {
    assert.equal((await post('access', {}, manager)).userId, adminId)
    await page.context().setExtraHTTPHeaders({ cookie: manager })
    const release = await holdAccessCheck()
    const checking = page.waitForRequest('**/-/media/access')
    const navigation = page.waitForResponse(r => r.request().isNavigationRequest() && r.url() === page.url())
    await page.evaluate(() => window.dispatchEvent(new Event('focus')))
    await checking
    const visible = await detail.isVisible()
    release()
    assert.equal((await navigation).status(), 403)
    await page.waitForLoadState('networkidle')
    assert.ok(visible)
    assert.equal(await page.getByText('图.png', { exact: true }).count(), 0)
    assert.equal(await page.getByRole('dialog').count(), 0)
    assert.equal(await page.locator('img[src*="/-/media/"], video, [download]').count(), 0)
  })
  await t.test('a granted administrator can upload privately and loses access on revocation', async () => {
    await visit('/media/upload', manager)
    await picker.setInputFiles({ name: '管理员上传.png', mimeType: 'image/png', buffer: image })
    await page.waitForURL(`${origin}/media/library`, { waitUntil: 'networkidle' })
    await page.getByRole('img', { name: '管理员上传.png' }).waitFor()
    await click('账户菜单')
    await page.getByRole('menu').waitFor()
    assert.equal(await page.getByRole('menuitem', { name: '全部上传' }).count(), 0)
    await page.keyboard.press('Escape')
    const list = await post('list', {}, manager)
    assert.equal(list.items.length, 1)
    const [{ id, shareId }] = list.items
    assert.equal(shareId, null)
    assert.notEqual(id, first)
    await post('items/read', { id }, alice, 404)
    assert.equal((await post('items/read', { id }, superuser)).id, id)
    await operator.getByRole('switch', { name: '撤销授权 · admin@example.org' }).click()
    await operator.getByRole('button', { name: '确认撤销' }).click()
    await operator.getByRole('switch', { name: '开通权限 · admin@example.org' }).waitFor()
    await page.evaluate(() => window.dispatchEvent(new Event('focus')))
    await page.getByRole('heading', { name: '你没有媒体访问权限' }).waitFor()
    assert.equal(await page.locator('img, video, [download]').count(), 0)
    assert.equal((await get(`/-/media/items/image?id=${id}`, manager)).status, 403)
  })
  await operator.close()
  await t.test('a stale resume entry keeps its original name and cannot reuse a deleted upload', async () => {
    const data = await sharp(image).resize(7, 9).png().toBuffer()
    const name = '断点原件.png'
    const task = await post(
      'uploads/create',
      {
        expectedUserId: a,
        filename: name,
        mediaType: 'image/png',
        size: data.length,
        contentSha256: createHash('sha256').update(data).digest('hex'),
      },
      alice,
    )
    await visit('/media/upload', alice)
    const recover = page.locator('input[type=file][aria-label=重选原件]')
    const choose = async (filename: string, buffer: Buffer) => {
      const choosing = page.waitForEvent('filechooser')
      await click('重选原件')
      await choosing
      await recover.setInputFiles({ name: filename, mimeType: 'image/png', buffer })
    }
    await choose('错误.png', Buffer.alloc(data.length))
    await page.getByRole('alert').filter({ hasText: '完整摘要不符' }).waitFor()
    const retained = await page.getByText(name, { exact: true }).isVisible()
    assert.equal((await post('uploads/read', { id: task.id }, alice)).offset, 0)
    const completed = await upload(data, name, 'image/png', alice)
    await post('items/delete', { id: completed }, alice)
    // A stale upload can return 404 while the tab is already rechecking its identity.
    const reading = page.waitForRequest('**/-/media/uploads/read')
    const read = deferred()
    await page.route(
      '**/-/media/uploads/read',
      async route => {
        await read.promise
        await route.continue()
      },
      { times: 1 },
    )
    await choose(name, data)
    await reading
    const before = accessChecks
    const release = await holdAccessCheck()
    const checking = page.waitForRequest('**/-/media/access')
    await page.evaluate(() => window.dispatchEvent(new Event('focus')))
    await checking
    const missing = page.waitForResponse('**/-/media/uploads/read')
    read.resolve()
    await (await missing).finished()
    await click('账户菜单')
    await page.keyboard.press('Escape')
    release()
    await page.waitForFunction(
      () => location.pathname === '/media/library' || document.body.textContent?.includes('断点已失效'),
    )
    assert.equal(page.url(), `${origin}/media/upload`)
    assert.ok(retained)
    assert.equal(accessChecks - before, 1)
  })
  await t.test('revocation stops the upload queue and removes all names before entering the denial page', async () => {
    await visit('/media/upload', alice)
    let creates = 0
    await page.route('**/-/media/uploads/create', route => {
      creates++
      return route.continue()
    })
    await page.route(
      '**/-/media/uploads/chunk',
      async route => {
        await grant(a, false)
        await route.continue()
      },
      { times: 1 },
    )
    await picker.setInputFiles([
      { name: '撤权前.png', mimeType: 'image/png', buffer: await sharp(image).resize(8, 5).png().toBuffer() },
      { name: '撤权后.png', mimeType: 'image/png', buffer: await sharp(image).resize(8, 6).png().toBuffer() },
    ])
    await page.getByRole('heading', { name: '你没有媒体访问权限' }).waitFor()
    assert.equal(creates, 1)
    assert.equal(await page.getByText(/撤权[前后]\.png/u).count(), 0)
    await grant(a)
    const tasks = await post('uploads/list', {}, alice)
    assert.equal(tasks.length, 1)
    assert.equal(tasks[0].offset, 0)
    await post('uploads/delete', { id: tasks[0].id }, alice)
  })
  await post('items/delete', { id: first }, alice)
  assert.equal((await get(file, superuser)).status, 404)
  assert.deepEqual(await post('tags', {}, alice), [])
  assert.equal((await get(`/-/media/items/download?id=${second}`, bob)).status, 200)
  await t.test('a mobile gallery waits to load distant photos until their tiles scroll into view', async () => {
    const longName = `${'山谷的第一束光'.repeat(8)}.png`
    for (let i = 1; i < 10; i++) {
      await upload(
        await sharp(image)
          .resize(10 + i, 4)
          .png()
          .toBuffer(),
        i === 9 ? longName : `photo-${i}.png`,
        'image/png',
        bob,
      )
    }
    await page.setViewportSize({ width: 390, height: 844 })
    await visit('/media/library', bob)
    const filename = await panel.getByRole('heading', { name: longName }).boundingBox()
    const menu = await panel.getByRole('button', { name: '更多操作' }).boundingBox()
    assert.ok(filename && menu && menu.y >= filename.y + filename.height)
    const path = `/-/media/items/image?id=${second}`
    const requests = await page.evaluate(() =>
      performance
        .getEntriesByType('resource')
        .map(entry => entry.name)
        .filter(name => name.includes('/-/media/items/image')),
    )
    assert.ok(requests.length > 0 && requests.length < 10)
    assert.equal(new Set(requests).size, requests.length)
    assert.ok(!requests.includes(origin + path))
    const strip = page.getByRole('region', { name: '媒体缩略带' })
    const last = strip.getByRole('button', { name: '图.png', exact: true })
    const response = page.waitForResponse(origin + path)
    await last.scrollIntoViewIfNeeded()
    assert.equal((await response).status(), 200)
    await last.locator('img').evaluate((img: HTMLImageElement) => img.decode())
  })
  const selected = await post('items/visibility', { id: second, enabled: true }, bob)
  await recommend(second, true)
  await t.test('cancelling logout retains access and confirmation ends only the current web session', async () => {
    await visit('/media/library', bob)
    const confirm = page.getByRole('alertdialog')
    const logout = async () => {
      await click('账户菜单')
      await page.getByRole('menuitem', { name: '退出登录' }).click()
    }
    await logout()
    await confirm.getByRole('button', { name: '取消' }).click()
    await page.locator('[aria-label="账户菜单"]:focus').waitFor()
    assert.equal((await post('access', {}, bob)).userId, b)
    await logout()
    const end = page.waitForRequest('**/-/auth-center/logout?scene=web')
    await confirm.getByRole('button', { name: '确认退出' }).click()
    assert.equal((await end).method(), 'DELETE')
    await page.waitForURL(`${origin}/`)
    await post('access', {}, bob, 401)
    assert.equal((await post('access', {}, alice)).userId, a)
  })
  await t.test(
    'a missing account service hides the gallery without interrupting Home and recovers on return',
    async () => {
      assert.ok((await homepage()).includes(share(selected.shareId)))
      await users.stop()
      const offline = await homepage()
      assert.ok(!offline.includes(share(selected.shareId)))
      assert.match(offline, /id="main"/u)
      const restored = await createUserCenterApp(registry.address).start()
      cleanup.defer(() => restored.stop())
      const timeout = AbortSignal.timeout(8000)
      while (!(await homepage()).includes(share(selected.shareId))) await delay(100, undefined, { signal: timeout })
    },
  )
  assert.deepEqual(errors, [])
})
