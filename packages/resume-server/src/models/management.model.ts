import { defineModel, defineModelOperation, type ModelCall, type InferModel } from '@ainess/model'
import type { EntityManager } from 'typeorm'
import { z } from 'zod'
import { ResumeEntity, ShareEntity, SnapshotEntity, type ShareRow } from '../entities/resume.js'
import {
  adminDelete,
  adminPageSize,
  byId,
  resumesFilter,
  sharesFilter,
  type ListFilters,
  resumePublicDocumentSchema,
  resumeDocumentSchema,
} from '../protocol/contracts.js'
import { ResumeError } from './errors.js'
import type { Identity } from './resume.model.js'
import { shareView } from './resume-store.js'

function manage<S extends z.ZodType, T>(
  schema: S,
  execute: (db: EntityManager, input: z.output<S>, signal?: AbortSignal) => Promise<T>,
) {
  return defineModelOperation({
    schema,
    inject: ['typeorm'],
    async execute(input, { caller, signal }: ModelCall<Identity>, { typeorm }) {
      if (!caller?.isSuperAdmin) throw new ResumeError('forbidden', '无权访问')
      signal?.throwIfAborted()
      const result = await execute(typeorm.manager, input as z.output<S>, signal)
      signal?.throwIfAborted()
      return result
    },
  })
}

type RecordRow = {
  id: string
  owner: string
  name: string
  title: string
  city: string
  revision: number
  created: Date
  updated: Date
  shares: number
  shareId: string
  note: string
  theme: ShareRow['theme']
  shared: Date
  expires: Date
  revoked: Date | null
  source: number
  document: unknown
}
function records(db: EntityManager, sharing: boolean, detail = false) {
  const query = db
    .createQueryBuilder(ResumeEntity, 'r')
    .select('r.id', 'id')
    .addSelect('r.ownerUserId', 'owner')
    .addSelect("r.draft_document->'basics'->>'name'", 'name')
    .addSelect("r.draft_document->'basics'->>'title'", 'title')
    .addSelect("r.draft_document->'basics'->>'city'", 'city')
    .addSelect('r.draftRevision', 'revision')
    .addSelect('r.createdAt', 'created')
    .addSelect('r.updatedAt', 'updated')
    .addSelect(q => q.select('count(*)::int').from(ShareEntity, 'c').where('c.resume_id=r.id'), 'shares')
  if (sharing)
    query
      .innerJoin(ShareEntity.options.name, 's', 's.resumeId=r.id')
      .innerJoin(SnapshotEntity.options.name, 'v', 'v.id=s.snapshotId AND v.resumeId=r.id')
      .addSelect('s.id', 'shareId')
      .addSelect('v.sourceRevision', 'source')
      .addSelect('s.note', 'note')
      .addSelect('s.theme', 'theme')
      .addSelect('s.createdAt', 'shared')
      .addSelect('s.expiresAt', 'expires')
      .addSelect('s.revokedAt', 'revoked')
  if (detail) query.addSelect(sharing ? 'v.publicDocument' : 'r.draftDocument', 'document')
  return query
}
function summary(r: RecordRow, now: Date) {
  const { id, owner, name, title, city, revision, created, updated, shares } = r
  const share = r.shareId
    ? shareView(
        {
          id: r.shareId,
          theme: r.theme,
          note: r.note,
          createdAt: r.shared,
          expiresAt: r.expires,
          revokedAt: r.revoked,
        },
        now,
        r.source,
      )
    : null
  return {
    owner,
    resume: {
      id,
      name,
      title,
      city,
      revision,
      createdAt: created.toISOString(),
      updatedAt: updated.toISOString(),
      shares,
    },
    share,
  }
}
function list(db: EntityManager, filters: ListFilters & { owners: string[] }, sharing: boolean) {
  return db.transaction('REPEATABLE READ', async tx => {
    const { page, keyword, order, owners, hasShares, resumeId, status, theme } = filters
    const now = new Date()
    const query = records(tx, sharing)
    if (keyword) {
      const columns = [
        "r.draft_document->'basics'->>'name'",
        "r.draft_document->'basics'->>'title'",
        "r.draft_document->'basics'->>'city'",
      ]
      if (sharing) columns.push('s.note')
      query.andWhere(
        '(' +
          [
            ...columns.map(field => `strpos(lower(${field}),lower(:keyword))>0`),
            'r.owner_user_id=ANY(:owners::uuid[])',
          ].join(' OR ') +
          ')',
        { keyword, owners },
      )
    }
    if (hasShares !== undefined)
      query.andWhere(
        (hasShares ? '' : 'NOT ') +
          'EXISTS ' +
          query.subQuery().select('1').from(ShareEntity, 'c').where('c.resume_id=r.id').getQuery(),
      )
    if (resumeId) query.andWhere('r.id=:resumeId', { resumeId })
    if (theme) query.andWhere('s.theme=:theme', { theme })
    if (status === 'revoked') query.andWhere('s.revokedAt IS NOT NULL')
    else if (status)
      query.andWhere(`s.revokedAt IS NULL AND s.expiresAt ${status === 'active' ? '>' : '<='} :now`, { now })
    const dir = order === 'asc' ? 'ASC' : 'DESC'
    const count = await query.clone().select('COUNT(*)::int', 'total').getRawOne<{ total: number }>()
    const rows = await query
      .orderBy(sharing ? 's.createdAt' : 'r.updatedAt', dir)
      .addOrderBy(sharing ? 's.id' : 'r.id', dir)
      .offset((page - 1) * adminPageSize)
      .limit(adminPageSize)
      .getRawMany<RecordRow>()
    return { items: rows.map(row => summary(row, now)), page, total: count?.total ?? 0 }
  })
}
async function read(db: EntityManager, id: string, sharing: boolean) {
  const row = await records(db, sharing, true)
    .where(sharing ? 's.id=:id' : 'r.id=:id', { id })
    .getRawOne<RecordRow>()
  if (!row) throw new ResumeError('not-found', '记录已删除')
  return {
    ...summary(row, new Date()),
    ...(sharing
      ? { kind: 'share' as const, document: resumePublicDocumentSchema.parse(row.document) }
      : { kind: 'draft' as const, document: resumeDocumentSchema.parse(row.document) }),
  }
}
const search = { owners: z.array(z.uuid()) }
const model = defineModel('resumeManagement', {
  list: manage(resumesFilter.extend(search), (db, input) => list(db, input, false)),
  shares: manage(sharesFilter.extend(search), (db, input) => list(db, input, true)),
  read: manage(byId, (db, { id }) => read(db, id, false)),
  readShare: manage(byId, (db, { id }) => read(db, id, true)),
  delete: manage(adminDelete, (db, { id, expectedRevision }, signal) =>
    db.transaction(async tx => {
      const repo = tx.getRepository(ResumeEntity)
      const row = await repo.findOne({
        where: { id },
        select: { id: true, draftRevision: true },
        lock: { mode: 'pessimistic_write' },
      })
      if (!row) throw new ResumeError('not-found', '记录已删除')
      if (row.draftRevision !== expectedRevision) throw new ResumeError('conflict', '简历已经更新，请刷新后重新确认')
      await repo.delete(id)
      signal?.throwIfAborted()
      return { done: true }
    }),
  ),
})
declare module '@ainess/model' {
  interface ModelTypes {
    resumeManagement: InferModel<typeof model>
  }
}
export default model
