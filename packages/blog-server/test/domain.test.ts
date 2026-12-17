import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import test from 'node:test'
import { databaseUrl, startBlog } from './support/application.ts'

const admin = { caller: { userId: randomUUID(), isSuperAdmin: true } }
const reader = { caller: { userId: randomUUID() } }
const guest = { caller: null }

test('management authorization keeps admin access separate from delegated scopes', async () => {
  const { requireManagement } = await import('../dist/models/operations.js')
  const read = 'blog:posts:read'
  const delegated = { ...admin.caller, scopes: [read] }
  requireManagement(admin.caller, read)
  requireManagement(delegated, read)
  assert.throws(() => requireManagement({ ...admin.caller, scopes: [] }, read), { code: 'forbidden', scope: read })
  assert.throws(() => requireManagement(reader.caller), { code: 'forbidden' })
  assert.throws(() => requireManagement({ scopes: [read] }, read), { code: 'unauthorized' })
  assert.throws(() => requireManagement({ unavailable: true }), { code: 'unavailable' })
})
test('every published post operation shares its scope with the MCP entry and permission catalog', async () => {
  const { postOperationScopes, catalog } = await import('../dist/protocol/scopes.js')
  assert.deepEqual(Object.keys(postOperationScopes).sort(), [
    'archive',
    'audit',
    'create',
    'delete',
    'list',
    'publish',
    'read',
    'update',
  ])
  for (const [operation, scope] of Object.entries(postOperationScopes)) {
    const controller = (await import(`../dist/controllers/(mcp)/posts/${operation}.mcp.js`)).default
    assert.equal(controller.info.scope, scope)
    assert.ok(catalog.permissions.some(p => p.scope === scope && p.delegable))
  }
})
test('Blog runs its own schema and operations through Ainess', { skip: !databaseUrl }, async t => {
  const { db, schema, app, start } = await startBlog(t)
  await t.test('nine business tables keep the column sets, keys, indexes and checks', async () => {
    const columns = await db.query(
      `SELECT table_name, string_agg(column_name, ',' order by ordinal_position) as names
 FROM information_schema.columns WHERE table_schema=$1 GROUP BY table_name`,
      [schema],
    )
    assert.deepEqual(Object.fromEntries(columns.rows.map(row => [row.table_name, row.names])), {
      blog_categories: 'id,name,slug,description,sort_order,created_at,updated_at',
      blog_tags: 'id,name,slug,created_at,updated_at',
      blog_posts:
        'id,category_id,title,slug,summary,content,status,published_at,view_count,version,created_at,updated_at',
      blog_post_tags: 'post_id,tag_id',
      blog_post_view_marks: 'post_id,subject_hash,counted_at,updated_at',
      blog_post_likes: 'post_id,user_id,created_at',
      blog_comments:
        'id,post_id,user_id,content,ip_address,user_agent,ip_location,client_label,reply_content,replied_at,status,version,created_at,updated_at',
      blog_friend_links: 'id,name,url,description,logo_url,enabled,sort_order,created_at,updated_at',
      blog_pages: 'id,title,slug,summary,content,status,position,sort_order,published_at,version,created_at,updated_at',
    })
    const keys = await db.query(
      `SELECT contype, count(*)::int AS count FROM pg_constraint
 WHERE connamespace=$1::regnamespace AND contype IN ('p','c','f','u') GROUP BY contype`,
      [schema],
    )
    assert.deepEqual(Object.fromEntries(keys.rows.map(row => [row.contype, row.count])), { p: 9, c: 16, f: 6, u: 7 })
    assert.equal(
      (await db.query("SELECT 1 FROM pg_indexes WHERE schemaname=$1 AND indexname LIKE 'idx_blog_%'", [schema]))
        .rowCount,
      10,
    )
  })
  const {
    blogCategories: categories,
    blogTags: tags,
    blogPosts: posts,
    blogPages: pages,
    blogFriends: friends,
    blogPublic: read,
  } = app.ctx.models
  const categoryInput = { name: '程序设计', slug: 'code', description: null, sortOrder: -1 }
  await assert.rejects(categories.create(categoryInput, guest), { code: 'unauthorized' })
  await assert.rejects(categories.create(categoryInput, reader), { code: 'forbidden' })
  const category = await categories.create(categoryInput, admin)
  const tag = await tags.create({ name: 'Node', slug: 'node' }, admin)
  const tag2 = await tags.create({ name: 'JS', slug: 'js' }, admin)
  await t.test('shared management loading validates filters and reads only a selected record', async () => {
    const { managementRecords } = await import('../dist/http/management.js')
    const call = { ...admin, signal: AbortSignal.timeout(3000) }
    const page = await managementRecords(tags, { limit: ['1'], id: [tag.id] }, call)
    assert.equal(page.items.length, 1)
    assert.equal(page.item?.id, tag.id)
    assert.equal((await managementRecords(categories, {}, call)).item, null)
    await assert.rejects(managementRecords(tags, { id: [tag.id, tag2.id] }, call), { code: 'invalid' })
    await assert.rejects(managementRecords(categories, { unknown: ['1'] }, call), { name: 'ZodError' })
  })
  const input = {
    categoryId: category.id,
    title: '文章标题',
    slug: 'list',
    content: '## 测试\n\n内容',
    summary: null,
    tagIds: [tag.id, tag2.id],
  }
  const draft = await posts.create(input, admin)
  const id = draft.id
  const scoped = { caller: { userId: reader.caller.userId, scopes: ['blog:posts:read'] } }
  assert.equal((await posts.read({ id }, scoped)).id, id)
  await assert.rejects(posts.delete({ id }, scoped), { code: 'forbidden' })
  await assert.rejects(posts.publish({ id }, scoped), { code: 'forbidden' })
  await assert.rejects(posts.update({ ...input, id }, scoped), { code: 'forbidden' })
  await t.test(
    'unscoped users cannot manage content, validation rejects forged fields and missing references',
    async () => {
      assert.equal(draft.status, 'draft')
      assert.equal(draft.version, 1)
      assert.equal(draft.publishedAt, null)
      assert.equal(await read.readPost({ slug: input.slug }, guest), null)
      assert.equal((await read.listCategories({}, guest))[0].postCount, 0)
      for (const fields of [
        { tagIds: [tag.id, tag.id] },
        { tagIds: [tag.id, tag.id.toUpperCase()] },
        { tagIds: Array.from({ length: 21 }, () => randomUUID()) },
        { userId: reader.caller.userId },
        { status: 'published' },
        { coverUrl: 'https://example.org/image.jpg' },
        { slug: 'bad--slug' },
        { content: '文'.repeat(1000001) },
      ]) {
        assert.equal(posts.create.inputSchema.safeParse({ ...input, ...fields }).success, false)
      }
      await assert.rejects(posts.update({ ...input, id, title: 'unexpected', tagIds: [randomUUID()] }, admin), {
        code: 'missing',
      })
      assert.equal((await posts.read({ id }, admin)).title, input.title)
      await assert.rejects(categories.delete({ id: category.id }, admin), { code: 'conflict' })
      await assert.rejects(categories.create({ ...categoryInput, name: '其他' }, admin), { code: 'conflict' })
      await assert.rejects(posts.read({ id }, reader), { code: 'forbidden' })
    },
  )
  await t.test('audit checks missing and duplicate summaries without imposing a length', async () => {
    const { categoryId, tagIds, title, content } = input
    async function summaryFindings(summary: string | null) {
      const result = await posts.audit({ categoryId, tagIds, title, summary, content }, admin)
      return result.findings.filter(item => item.field === 'summary').map(item => item.ruleId)
    }
    assert.deepEqual(await summaryFindings('短'), [])
    assert.deepEqual(await summaryFindings('一段介绍。'.repeat(100)), [])
    assert.equal(posts.create.inputSchema.safeParse({ ...input, summary: '字'.repeat(501) }).success, false)
    assert.deepEqual(await summaryFindings(null), ['SUMMARY_MISSING'])
    assert.deepEqual(await summaryFindings(title), ['SUMMARY_DUPLICATES_TITLE'])
  })
  await t.test('audit uses real taxonomy, draft may be blocked, publishing and live edits must pass', async () => {
    const { categoryId, tagIds, title, summary } = input
    const invalid = { categoryId, tagIds, title, summary, content: '# 一级\n\n[链接](javascript:bad)' }
    const audit = await posts.audit(invalid, admin)
    assert.equal(audit.publishable, false)
    assert.equal(audit.findings[0].severity, 'block')
    assert.equal(audit.findings[0].location?.line, 1)
    const blocked = await posts.update({ ...input, ...invalid, id }, admin)
    await assert.rejects(posts.publish({ id }, admin), { code: 'blocked' })
    const updated = await posts.update({ ...input, id }, admin)
    assert.equal(updated.version, blocked.version + 1)
    const same = await posts.update({ ...input, id, tagIds: [tag2.id, tag.id] }, admin)
    assert.equal(same.version, updated.version)
    assert.deepEqual(same.updatedAt, updated.updatedAt)
    const live = await posts.publish({ id }, admin)
    assert.equal(live.status, 'published')
    await assert.rejects(
      posts.update({ ...input, id }, { caller: { userId: reader.caller.userId, scopes: ['blog:posts:write'] } }),
      { code: 'forbidden' },
    )
    assert.equal((await posts.publish({ id }, admin)).version, live.version)
    await assert.rejects(posts.update({ ...input, ...invalid, id }, admin), { code: 'blocked' })
    assert.equal((await read.readPost({ slug: input.slug }, guest))?.content, input.content)
    await assert.rejects(posts.delete({ id }, admin), { code: 'conflict' })
    const archived = await posts.archive({ id }, admin)
    assert.equal(await read.readPost({ slug: input.slug }, guest), null)
    assert.equal((await posts.archive({ id }, admin)).version, archived.version)
    assert.deepEqual((await posts.publish({ id }, admin)).publishedAt, live.publishedAt)
  })
  await t.test('pages keep independent publication dates, placement, null filters and original Markdown', async () => {
    const page = {
      title: '关于',
      slug: 'about',
      summary: '站点信息',
      position: 'both',
      sortOrder: 0,
      content: '# 自述\r\n\n中文 😀',
    } as const
    const item = await pages.create(page, admin)
    const key = { id: item.id }
    assert.equal((await pages.archive(key, admin)).publishedAt, null)
    const live = await pages.publish(key, admin)
    assert.equal((await pages.update({ ...page, ...key }, admin)).version, live.version)
    for (const position of ['sidebar', 'navigation'] as const)
      assert.equal((await read.listPages({ position }, guest)).length, 1)
    await pages.update({ ...page, ...key, position: null }, admin)
    assert.equal((await read.listPages({ position: 'sidebar' }, guest)).length, 0)
    assert.equal((await read.listPages({ position: null }, guest)).length, 1)
    assert.equal((await read.readPage({ slug: 'about' }, guest))?.content, page.content)
    await assert.rejects(pages.delete(key, admin), { code: 'conflict' })
    await pages.archive(key, admin)
    assert.equal(await read.readPage({ slug: 'about' }, guest), null)
    const again = await pages.publish(key, admin)
    assert.ok(again.publishedAt && live.publishedAt && again.publishedAt > live.publishedAt)
    await pages.archive(key, admin)
    await pages.delete(key, admin)
  })
  await t.test('disabled friends stay editable, deleting a tag removes only links', async () => {
    const values = {
      name: '朋友',
      url: 'https://example.org/',
      description: null,
      logoUrl: null,
      enabled: true,
      sortOrder: 1,
    }
    const friend = await friends.create(values, admin)
    const key = { id: friend.id }
    await assert.rejects(friends.create(values, admin), { code: 'conflict' })
    assert.equal((await read.listFriends({}, guest)).length, 1)
    await friends.disable(key, admin)
    assert.equal((await read.listFriends({}, guest)).length, 0)
    assert.equal((await friends.read(key, admin)).enabled, false)
    await friends.enable(key, admin)
    await friends.delete(key, admin)
    await tags.delete({ id: tag2.id }, admin)
    assert.deepEqual(
      (await posts.read({ id }, admin)).tags.map(row => row.id),
      [tag.id],
    )
  })
  await app.stop()
  const restarted = await start()
  assert.equal((await restarted.ctx.models.blogPosts.read({ id }, admin)).status, 'published')
})
