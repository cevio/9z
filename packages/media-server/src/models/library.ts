import { isSuperAdmin } from '@9z/user-center-shared/users'
import { randomUUID } from 'node:crypto'
import { In, IsNull, type EntityManager } from 'typeorm'
import { z } from 'zod'
import { Item, Tag, Link, type TagRow, type ItemRow } from '../entities/media.js'
import { video, maxTags, maxTagInput, maxTagLength, normalizedNames } from '../protocol/media.js'
import {
  type Access,
  idInput,
  toggleItem,
  privateItem,
  empty,
  uuid,
  item,
  lockWrite,
  operation,
  originalPath,
  required,
  MediaError,
} from './access.js'
import { conversionState, cleanDeleted } from './processing.js'

function tagInfo({ id, name, createdAt, imageCount, videoCount }: TagRow) {
  return { id, name, createdAt: createdAt.toISOString(), imageCount, videoCount, mediaCount: imageCount + videoCount }
}
async function attached(db: EntityManager, rows: ItemRow[]) {
  const map = new Map<string, ReturnType<typeof tagInfo>[]>()
  if (!rows.length) return map
  const links = await db.findBy(Link, { mediaId: In(rows.map(r => r.id)) })
  if (!links.length) return map
  const tags = await db.find(Tag, {
    where: { owner: rows[0].owner, id: In(links.map(l => l.tagId)) },
    order: { normalized: 'ASC' },
  })
  const byId = new Map(tags.map(t => [t.id, tagInfo(t)]))
  for (const link of links) {
    const info = byId.get(link.tagId)
    if (!info) continue
    const values = map.get(link.mediaId) ?? []
    values.push(info)
    map.set(link.mediaId, values)
  }
  return map
}
async function describe(access: Access, rows: ItemRow[]) {
  const tags = await attached(access.db, rows)
  return Promise.all(
    rows.map(async row => {
      const { id, owner, filename, mediaType, createdAt, sha256, size, width, height, shareId } = row
      return {
        id,
        filename,
        mediaType,
        sha256,
        size,
        width,
        height,
        shareId,
        createdAt: createdAt.toISOString(),
        owned: owner === access.actor.userId,
        tags: tags.get(id) ?? [],
        conversion: await conversionState(access, row),
      }
    }),
  )
}
export async function detail(access: Access, row: ItemRow) {
  await originalPath(access.storage.root, row)
  return (await describe(access, [row]))[0]
}
const cursor = z.strictObject({ createdAt: z.iso.datetime(), id: uuid })
export const mediaFilters = z.strictObject({
  kind: z.enum(['image', 'video']).optional(),
  visibility: z.enum(['private', 'public']).optional(),
})
const listing = mediaFilters.extend({
  tagId: uuid.optional(),
  cursor: z
    .string()
    .min(1)
    .max(512)
    .regex(/^[\w-]+$/u)
    .optional(),
})
async function list(access: Access, { kind, tagId, cursor: encoded, visibility }: z.output<typeof listing>) {
  const {
    db,
    actor: { userId: owner },
  } = access
  const query = db.createQueryBuilder(Item, 'm').where({ owner, deleted: IsNull() })
  if (kind) query.andWhere('m.mediaType LIKE :type', { type: `${kind}/%` })
  if (tagId) {
    required(await db.findOneBy(Tag, { id: tagId, owner }))
    query.innerJoin(Link.options.name, 'l', 'l.mediaId=m.id AND l.tagId=:tagId', { tagId })
  }
  if (visibility) query.andWhere(visibility === 'private' ? 'm.shareId IS NULL' : 'm.shareId IS NOT NULL')
  if (encoded) {
    let value: unknown
    try {
      value = JSON.parse(Buffer.from(encoded, 'base64url').toString())
    } catch {
      throw new MediaError(400, '分页参数无效')
    }
    const after = cursor.parse(value)
    query.andWhere('(m.createdAt,m.id) < (:createdAt,:id)', after)
  }
  const rows = await query.orderBy('m.createdAt', 'DESC').addOrderBy('m.id', 'DESC').limit(11).getMany()
  const items = await describe(access, rows.slice(0, 10))
  const last = items.at(-1)
  return {
    items,
    nextCursor:
      rows.length > 10 && last
        ? Buffer.from(JSON.stringify({ id: last.id, createdAt: last.createdAt })).toString('base64url')
        : null,
  }
}
const names = z.array(z.string().min(1).max(maxTagInput)).max(maxTags)
// Owner lock serializes tag creation, count changes and orphan removal, including file deletion.
async function replaceTags(db: EntityManager, row: ItemRow, desired: Map<string, string>) {
  const { owner, id: mediaId } = row
  const links = await db.findBy(Link, { mediaId })
  const previous = new Set(links.map(l => l.tagId))
  const tags = await db.find(Tag, {
    where: [
      { owner, id: In([...previous]) },
      { owner, normalized: In([...desired.keys()]) },
    ],
    order: { id: 'ASC' },
  })
  const counter = video(row.mediaType) ? 'videoCount' : 'imageCount'
  for (const tag of tags) {
    const wanted = desired.delete(tag.normalized)
    if (wanted === previous.has(tag.id)) continue
    const key = { mediaId, tagId: tag.id }
    if (wanted) await db.insert(Link, key)
    else await db.delete(Link, key)
    tag[counter] += wanted ? 1 : -1
    if (!tag.imageCount && !tag.videoCount) await db.delete(Tag, { id: tag.id, owner })
    else await db.update(Tag, { id: tag.id, owner }, { imageCount: tag.imageCount, videoCount: tag.videoCount })
  }
  for (const [normalized, name] of desired) {
    const id = randomUUID()
    await db.insert(Tag, {
      id,
      owner,
      name,
      normalized,
      createdAt: new Date(),
      imageCount: 0,
      videoCount: 0,
      [counter]: 1,
    })
    await db.insert(Link, { tagId: id, mediaId })
  }
}
async function change<T>(access: Access, id: string, write: (tx: Access, row: ItemRow) => Promise<T>) {
  return access.db.transaction(async db => {
    const tx = { ...access, db }
    await lockWrite(db, access.actor)
    return write(tx, await item(tx, id, true))
  })
}
async function tags({ db, actor }: Access) {
  const rows = await db.find(Tag, {
    where: { owner: actor.userId },
    order: { normalized: 'ASC', id: 'ASC' },
    take: 200,
  })
  return rows.map(tagInfo)
}

export const library = {
  access: operation(empty, async ({ actor }) => actor),
  list: operation(listing, list),
  read: operation(idInput, async (a, { id }) => {
    const row = await item(a, id)
    return { ...(await detail(a, row)), ...(isSuperAdmin(a.actor.level) && { recommended: !!row.recommendedAt }) }
  }),
  tags: operation(empty, tags),
  directory: operation(empty, async access => {
    const result = await tags(access)
    if (!result.length) return []
    const rows = await access.db
      .createQueryBuilder()
      .select(['ranked.tag', 'ranked.id', 'ranked.mime'])
      .from(
        q =>
          q
            .from(Link, 'l')
            .innerJoin(Item.options.name, 'm', 'm.id=l.mediaId AND m.owner=:owner AND m.deleted IS NULL', {
              owner: access.actor.userId,
            })
            .select('l.tagId', 'tag')
            .addSelect('m.id', 'id')
            .addSelect('m.mediaType', 'mime')
            .addSelect('row_number() OVER (PARTITION BY l.tagId ORDER BY m.createdAt DESC, m.id DESC)', 'pos')
            .where('l.tagId IN (:...tags)', { tags: result.map(t => t.id) }),
        'ranked',
      )
      .where('ranked.pos <= 2')
      .orderBy('ranked.pos')
      .getRawMany<{ tag: string; id: string; mime: string }>()
    const covers = new Map<string, { id: string; type: string }[]>()
    for (const { tag, id, mime } of rows) {
      const group = covers.get(tag) ?? []
      group.push({ id, type: mime })
      covers.set(tag, group)
    }
    return result.map(t => ({ ...t, covers: covers.get(t.id) ?? [] }))
  }),
  setTags: operation(idInput.extend({ names }), async (access, { id, names }) => {
    const desired = normalizedNames(names)
    if (!desired) throw new MediaError(400, `标签应为 1 至 ${maxTagLength} 个字符`)
    return change(access, id, async (tx, row) => {
      await replaceTags(tx.db, row, desired)
      return (await attached(tx.db, [row])).get(id) ?? []
    })
  }),
  visibility: operation(toggleItem, (access, { id, enabled }) =>
    change(access, id, async ({ db }, row) => {
      const shareId = enabled ? (row.shareId ?? randomUUID()) : null
      await db.update(Item, { id }, enabled ? { shareId } : privateItem)
      return { id, shareId }
    }),
  ),
  delete: operation(idInput, async (access, { id }) => {
    const row = await change(access, id, async ({ db }, r) => {
      await replaceTags(db, r, new Map())
      await db.update(Item, { id }, { deleted: new Date(), ...privateItem })
      return r
    })
    return { id, cleaned: await cleanDeleted(access.db, access.storage, row) }
  }),
}
