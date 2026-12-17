import assert from 'node:assert/strict'
import { createHash, randomUUID } from 'node:crypto'
import test from 'node:test'
import { databaseUrl, startBlog } from './support/application.ts'

const admin = { caller: { isSuperAdmin: true, userId: randomUUID() } }
const reader = { caller: { userId: randomUUID(), userAgent: 'Chrome/126 Linux' } }
const guest = { caller: null }
const slug = 'first'
test('public reads, search, interaction and moderation use the same visible set', { skip: !databaseUrl }, async t => {
  const { app, db, schema } = await startBlog(t)
  const {
    blogPublic: read,
    blogPosts: posts,
    blogCategories: categories,
    blogTags: tags,
    blogComments: moderation,
  } = app.ctx.models
  const category = await categories.create({ name: '分类', slug: 'test', sortOrder: 0, description: null }, admin)
  const tag = await tags.create({ name: 'JavaScript', slug: 'js' }, admin)
  const fields = {
    categoryId: category.id,
    title: 'Hello World',
    slug,
    content: '测试一篇文章 %_\\',
    summary: null,
    tagIds: [tag.id],
  }
  const first = await posts.create(fields, admin)
  const second = await posts.create({ ...fields, slug: 'second', summary: '公开摘要', content: 'Another' }, admin)
  const draft = await posts.create({ ...fields, slug: 'hidden' }, admin)
  await posts.publish({ id: first.id }, admin)
  await posts.publish({ id: second.id }, admin)
  await db.query("UPDATE blog_posts SET published_at='2026-01-01 00:00:00.000001Z' WHERE id=$1", [first.id])
  await db.query("UPDATE blog_posts SET published_at='2026-01-01 00:00:00.000002Z' WHERE id=$1", [second.id])
  await t.test(
    'latest posts include only public links, dates and optional summaries in publication order',
    async () => {
      const latest = await read.latestPosts({}, guest)
      assert.deepEqual(
        latest.map(post => post.slug),
        ['second', 'first'],
      )
      assert.deepEqual(
        latest.map(post => post.summary),
        ['公开摘要', null],
      )
      assert.deepEqual(Object.keys(latest[0]).sort(), ['id', 'publishedAt', 'slug', 'summary', 'title'])
    },
  )
  await t.test('filtering and cursor order preserve microseconds, archive by UTC, literal wildcards', async () => {
    const page = await read.listPosts({ limit: 1, categorySlug: 'test', tagSlug: 'js' }, guest)
    assert.equal(page.total, 2)
    assert.equal(page.items[0].slug, 'second')
    assert.equal('content' in page.items[0], false)
    assert.ok(page.nextCursor)
    assert.equal((await read.listPosts({ limit: 1, cursor: page.nextCursor }, guest)).items[0].slug, slug)
    await assert.rejects(read.listPosts({ limit: 1, cursor: draft.id }, guest), { code: 'cursor' })
    assert.equal((await read.connections({ slug, relatedLimit: 6 }, guest))?.nextPost?.slug, 'second')
    assert.deepEqual(
      (await read.connections({ slug, relatedLimit: 6 }, guest))?.relatedPosts.map(p => p.slug),
      ['second'],
    )
    const archive = await read.archive({ year: 2025, limit: 10, monthLimit: 6 }, guest)
    assert.deepEqual(archive.months, [{ year: 2026, month: 1, count: 2 }])
    assert.equal(archive.total, 0)
    assert.equal(
      (
        await read.archive(
          { startYear: 2025, startMonth: 12, endMonth: 1, endYear: 2026, limit: 0, monthLimit: 6 },
          guest,
        )
      ).total,
      2,
    )
    assert.equal(read.archive.inputSchema.safeParse({ year: 2021, startMonth: 3 }).success, false)
    assert.equal((await read.search({ query: '%_\\', limit: 10 }, guest)).items.length, 1)
    assert.equal((await read.search({ query: 'hello world', limit: 10 }, guest)).items.length, 2)
    assert.equal((await posts.search({ query: 'hello world', page: 1, limit: 10 }, admin)).items.length, 3)
  })
  await t.test('management pages count the filtered set and paginate search, lists and UTC archives', async () => {
    const input = posts.search.inputSchema.parse({ query: 'hello world', status: 'published', limit: 1 })
    const hits = await posts.search(input, admin)
    assert.equal(hits.total, 2)
    assert.equal(hits.page, 1)
    const next = await posts.search({ ...input, page: 2 }, admin)
    assert.equal(next.pageSize, 1)
    assert.deepEqual([hits.items[0].id, next.items[0].id].sort(), [first.id, second.id].sort())
    assert.deepEqual(
      next.items[0].tags.map(row => row.id),
      [tag.id],
    )
    const empty = await posts.search({ ...input, page: 3 }, admin)
    assert.deepEqual(empty.items, [])
    assert.equal(empty.total, 2)
    assert.equal((await posts.search(posts.search.inputSchema.parse({ query: '%_\\' }), admin)).total, 2)
    assert.equal((await posts.search(posts.search.inputSchema.parse({ query: 'hello world' }), admin)).pageSize, 20)
    assert.equal(
      (await posts.listPage({ categoryId: category.id, status: 'draft', page: 1, limit: 20 }, admin)).total,
      1,
    )
    const filtered = await posts.archiveList({ year: 2026, month: 1, page: 2, limit: 1, monthLimit: 12 }, admin)
    assert.equal(filtered.total, 2)
    assert.deepEqual(
      filtered.items.map(post => post.id),
      [first.id],
    )
    assert.equal((await categories.list(categories.list.inputSchema.parse({}), admin)).pageSize, 20)
    for (const filter of [{ page: 0 }, { limit: 101 }, { page: Number.MAX_SAFE_INTEGER }])
      assert.equal(posts.search.inputSchema.safeParse({ ...input, ...filter }).success, false)
  })
  await t.test(
    'only administrators can pick posts by their title, including drafts, with a small projection',
    async () => {
      const input = posts.options.inputSchema.parse({ query: 'HELLO', limit: 2 })
      await assert.rejects(posts.options(input, reader), { code: 'forbidden' })
      const start = await posts.options(input, admin)
      const end = await posts.options({ ...input, page: 2 }, admin)
      assert.equal(start.total, 3)
      assert.equal(end.items.length, 1)
      const options = [...start.items, ...end.items]
      assert.deepEqual(options.map(item => item.id).sort(), [first.id, second.id, draft.id].sort())
      assert.deepEqual(Object.keys(options[0]).sort(), ['id', 'slug', 'status', 'title'])
      for (const query of ['Another', '%', '_'])
        assert.equal((await posts.options({ ...input, query }, admin)).total, 0)
    },
  )
  await t.test('archive filters keep earlier years beyond the sidebar month limit', async () => {
    await db.query("UPDATE blog_posts SET published_at='2024-12-31 23:59:59Z' WHERE id=$1", [first.id])
    const filtered = await read.archive({ year: 2024, limit: 10, monthLimit: 1 }, guest)
    assert.deepEqual(filtered.months, [{ year: 2026, month: 1, count: 1 }])
    assert.equal(filtered.total, 1)
    assert.deepEqual(filtered.years, [2026, 2024])
  })
  await t.test('views are unique under contention and do not edit content, cold Redis respects old marks', async () => {
    const key = { id: first.id }
    const before = await posts.read(key, admin)
    await read.readPost({ slug }, guest)
    await read.openPost({ slug }, guest)
    await read.openPost({ slug }, { caller: { ipAddress: '192.0.2.42', userAgent: 'TestBot/1' } })
    assert.equal((await posts.read(key, admin)).viewCount, 0)
    const hash = createHash('sha256').update(`user:${reader.caller.userId}`).digest('hex')
    await db.query(
      "INSERT INTO blog_post_view_marks(post_id,subject_hash,counted_at) VALUES($1,$2,now()-interval '23 hours')",
      [first.id, hash],
    )
    assert.equal((await read.openPost({ slug }, reader))?.engagement.viewCount, 0)
    const redis = app.ctx.ioredis
    assert.ok(databaseUrl)
    const url = new URL(databaseUrl)
    const cacheKey = JSON.stringify([
      '9z-blog',
      url.hostname,
      url.port,
      app.ctx.typeorm.driver.database,
      schema,
      first.id,
      hash,
    ])
    assert.ok(await redis.get(cacheKey))
    await redis.set(cacheKey, 'bad')
    await db.query("UPDATE blog_post_view_marks SET counted_at=now()-interval '25 hours'")
    await Promise.all(Array.from({ length: 8 }, () => read.openPost({ slug }, reader)))
    const after = await posts.read(key, admin)
    assert.equal(after.viewCount, 1)
    assert.equal(after.version, before.version)
    assert.deepEqual(after.updatedAt, before.updatedAt)
    await read.openPost({ slug }, { caller: { ipAddress: '192.0.2.42', userAgent: 'Chrome/126' } })
    assert.equal((await posts.read(key, admin)).viewCount, 2)
    assert.equal((await db.query('SELECT * FROM blog_post_view_marks')).rowCount, 2)
  })
  await t.test(
    'pending is private, moderation and replies are independent, public snapshots omit raw client metadata',
    async () => {
      const input = { postSlug: slug, content: '你好' }
      const page = { postSlug: slug, limit: 20, order: 'desc' } as const
      await assert.rejects(read.createComment(input, guest), { code: 'unauthorized' })
      await assert.rejects(read.createComment(input, { caller: { unavailable: true } }), { code: 'unavailable' })
      const comment = await read.createComment(input, reader)
      const key = { id: comment.id }
      assert.equal('userAgent' in comment, false)
      assert.equal((await read.listComments(page, reader)).total, 1)
      assert.equal((await read.listComments(page, guest)).total, 0)
      assert.equal((await read.listComments(page, reader)).items[0].pendingReview, true)
      assert.equal((await read.listComments(page, admin)).items.length, 0)
      assert.equal((await read.listComments(page, guest)).items.length, 0)
      const filter = moderation.list.inputSchema.parse({ postId: first.id })
      const comments = await moderation.list(filter, admin)
      assert.equal(comments.total, 1)
      assert.deepEqual(comments.items[0].post, { title: fields.title, slug, status: 'published' })
      assert.equal(comments.postTitle, fields.title)
      const none = await moderation.list({ ...filter, status: 'approved' }, admin)
      assert.equal(none.total, 0)
      assert.equal(none.postTitle, fields.title)
      const detail = await moderation.read(key, admin)
      assert.equal(detail.userAgent, 'Chrome/126 Linux')
      assert.deepEqual(detail.post, comments.items[0].post)
      await assert.rejects(read.listComments({ ...page, cursor: key.id }, guest), { code: 'cursor' })
      const reply = await moderation.reply({ ...key, replyContent: '收到' }, admin)
      assert.equal(reply.status, 'pending')
      assert.deepEqual(await moderation.reply({ ...key, replyContent: '收到' }, admin), reply)
      assert.equal((await moderation.reply({ ...key, replyContent: null }, admin)).repliedAt, null)
      await moderation.approve(key, admin)
      const visible = (await read.listComments(page, guest)).items[0]
      assert.equal(visible.client, 'Chrome · Linux')
      assert.equal('ipAddress' in visible, false)
      assert.equal((await read.recentComments({ limit: 5 }, guest))[0].post.slug, slug)
      await moderation.reject(key, admin)
      assert.equal((await read.listComments(page, reader)).items.length, 0)
      await moderation.delete(key, admin)
    },
  )
  await t.test('a Redis outage falls back to the exact rolling 24-hour PostgreSQL window', async t => {
    const userId = randomUUID()
    const hash = createHash('sha256').update(`user:${userId}`).digest('hex')
    const viewer = { caller: { userId } }
    const now = Date.now()
    const day = 24 * 60 * 60 * 1000
    const at = new Date(now - day)
    await db.query('INSERT INTO blog_post_view_marks(post_id,subject_hash,counted_at) VALUES($1,$2,$3)', [
      second.id,
      hash,
      at,
    ])
    const redis = app.ctx.ioredis
    const offline = async () => {
      throw new Error('Redis unavailable')
    }
    const get = t.mock.method(redis, 'get', offline)
    const set = t.mock.method(redis, 'set', offline)
    const clock = t.mock.method(Date, 'now', () => now)
    const target = { slug: second.slug }
    assert.equal((await read.openPost(target, viewer))?.engagement.viewCount, 0)
    clock.mock.mockImplementation(() => now + 1)
    assert.equal((await read.openPost(target, viewer))?.engagement.viewCount, 1)
    assert.equal((await read.openPost(target, viewer))?.engagement.viewCount, 1)
    assert.equal(get.mock.callCount(), 3)
    assert.equal(set.mock.callCount(), 2)
    const mark = await db.query('SELECT counted_at FROM blog_post_view_marks WHERE post_id=$1 AND subject_hash=$2', [
      second.id,
      hash,
    ])
    assert.equal(mark.rows[0].counted_at.getTime(), now + 1)
  })

  await t.test('likes use target state, archiving hides comments and stops writes, delete cascades', async () => {
    const like = { slug, liked: true }
    await assert.rejects(read.setLiked(like, guest), { code: 'unauthorized' })
    await Promise.all(Array.from({ length: 8 }, () => read.setLiked(like, reader)))
    assert.deepEqual(await read.setLiked(like, reader), { likeCount: 1, liked: true })
    assert.equal((await read.openPost({ slug }, reader))?.engagement.viewerState, 'liked')
    const comment = await read.createComment({ postSlug: slug, content: '收藏' }, reader)
    await moderation.approve({ id: comment.id }, admin)
    await posts.archive({ id: first.id }, admin)
    const detail = await moderation.read({ id: comment.id }, admin)
    const archived = await moderation.list(moderation.list.inputSchema.parse({ postId: first.id }), admin)
    assert.equal(detail.post.status, 'archived')
    assert.deepEqual(archived.items[0].post, detail.post)
    assert.equal((await read.recentComments({ limit: 5 }, guest)).length, 0)
    await assert.rejects(read.setLiked(like, reader), { code: 'missing' })
    await assert.rejects(read.createComment({ postSlug: slug, content: 'no' }, reader), { code: 'missing' })
    await posts.delete({ id: first.id }, admin)
    for (const table of ['blog_post_tags', 'blog_post_view_marks', 'blog_post_likes', 'blog_comments']) {
      assert.equal((await db.query(`SELECT 1 FROM ${table} WHERE post_id=$1`, [first.id])).rowCount, 0)
    }
  })
})
