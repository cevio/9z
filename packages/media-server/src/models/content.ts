import { defineModelOperation, type ModelCall } from '@ainess/model'
import { IsNull, Not } from 'typeorm'
import { z } from 'zod'
import { homeSettings, galleryOptions } from '../protocol/configs.js'
import { Item } from '../entities/media.js'
import { extensions, video } from '../protocol/media.js'
import { fileBytes, sizeOf, playback, poster } from '../services/files.js'
import { type Access, idInput, operation, originalPath, required, item, MediaError } from './access.js'
import { conversionState } from './processing.js'

function interval(range: string, total: number) {
  const match = /^bytes=(\d*)-(\d*)$/iu.exec(range)
  if (!match || (!match[1] && !match[2])) throw new MediaError(400, '仅支持单个字节范围')
  const start = match[1] ? Number(match[1]) : Math.max(0, total - Number(match[2]))
  const end = match[1] && match[2] ? Math.min(total - 1, Number(match[2])) : total - 1
  if (start > end) throw new MediaError(416, '请求范围不可用', total)
  return { start, end }
}
const fileInput = idInput.extend({
  kind: z.enum(['download', 'image', 'stream', 'poster', 'public']),
  range: z.string().optional(),
  head: z.boolean(),
})
async function content(a: Access, { id, kind, range, head }: z.output<typeof fileInput>) {
  const external = kind === 'public'
  const row = external
    ? required(await a.db.findOneBy(Item, { shareId: id, owner: a.actor.userId, deleted: IsNull() }))
    : await item(a, id)
  const isVideo = video(row.mediaType)
  const stream = kind === 'stream' || (external && isVideo)
  const cover = kind === 'poster'
  if (((stream || cover) && !isVideo) || (kind === 'image' && isVideo)) throw new MediaError(404, '文件不存在')
  const original = await originalPath(a.storage.root, row)
  if (stream && (await conversionState(a, row)).status !== 'ready') throw new MediaError(404, '播放副本尚未就绪')
  const path = stream ? playback(original) : cover ? poster(original) : original
  const size = required(stream ? row.playbackSize : cover ? await sizeOf(path) : row.size)
  const part = stream && range !== undefined ? interval(range, size) : undefined
  const type = stream ? 'video/mp4' : cover ? 'image/webp' : row.mediaType
  const fallback = `file.${extensions[type]}`
  const length = part ? part.end - part.start + 1 : size
  return {
    type,
    fallback,
    filename: external || stream || cover ? fallback : row.filename,
    inline: kind !== 'download',
    length,
    acceptRanges: stream,
    etag: stream ? `"${row.playbackHash}"` : undefined,
    range: part ? { start: part.start, total: size } : undefined,
    bytes: fileBytes(path, a.signal, part?.start, head ? 0 : length),
  }
}
export const files = {
  content: operation(fileInput, content),
  featured: defineModelOperation({
    schema: z.strictObject({ kind: z.enum(['image', 'video']) }),
    inject: ['typeorm', 'businessConfigs', 'mediaStorage'],
    async execute({ kind }, { signal }: ModelCall<null>, { typeorm, businessConfigs, mediaStorage }) {
      signal?.throwIfAborted()
      const { limit, byUpload } = galleryOptions(businessConfigs.read(homeSettings), kind)
      const db = typeorm.manager
      const time = byUpload ? 'createdAt' : 'recommendedAt'
      async function* pages() {
        let cursor: { date: Date | null; id: string } | undefined
        for (;;) {
          signal?.throwIfAborted()
          const query = db
            .createQueryBuilder(Item, 'm')
            .where({
              shareId: Not(IsNull()),
              recommendedAt: Not(IsNull()),
              deleted: IsNull(),
              playback: kind === 'video' ? 'ready' : 'not-applicable',
            })
            .orderBy(`m.${time}`, 'DESC')
            .addOrderBy('m.id', 'DESC')
            .limit(limit)
          if (cursor) query.andWhere(`(m.${time}, m.id) < (:date, :id)`, cursor)
          const rows = await query.getMany()
          if (!rows.length) return
          const items = await Promise.all(
            rows.map(async row => {
              signal?.throwIfAborted()
              try {
                await originalPath(mediaStorage.root, row)
              } catch (error) {
                if (error instanceof MediaError && error.status === 404) return null
                throw error
              }
              if (kind === 'video' && (await conversionState({ db, storage: mediaStorage }, row)).status !== 'ready')
                return null
              return { owner: row.owner, shareId: required(row.shareId) }
            }),
          )
          yield items.filter(row => row !== null)
          if (rows.length < limit) return
          const last = rows[rows.length - 1]
          cursor = { date: last[time], id: last.id }
        }
      }
      return { limit, pages: pages() }
    },
  }),
  publicOwner: defineModelOperation({
    schema: idInput,
    inject: ['typeorm'],
    async execute({ id }, { signal }: ModelCall<null>, { typeorm }) {
      signal?.throwIfAborted()
      return required(
        await typeorm.manager.findOne(Item, { where: { shareId: id, deleted: IsNull() }, select: { owner: true } }),
      ).owner
    },
  }),
}
