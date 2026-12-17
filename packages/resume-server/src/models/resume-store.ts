import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import { IsNull, MoreThan, type DataSource, type EntityManager } from 'typeorm'
import {
  resumeCodeSchema,
  sharePageSize,
  resumeDocumentSchema,
  resumeRecordSchema,
  resumeShareSchema,
  resumeShareCommandSchema,
  sharedResumeSchema,
  type ResumeDocument,
  DEFAULT_RESUME_SHARE_THEME,
  type ResumeShareTheme,
} from '../protocol/contracts.js'
import { ResumeError, workspaceChanged } from './errors.js'
import { projectPublicDocument } from '../protocol/public-document.js'
import { ResumeEntity, ShareEntity, SnapshotEntity, type ResumeRow, type ShareRow } from '../entities/resume.js'

const digest = (code: string) => createHash('sha256').update(code).digest('hex')
const acknowledged = { done: true as const }

export function resumeView(row: ResumeRow) {
  return resumeRecordSchema.parse({
    id: row.id,
    document: row.draftDocument,
    revision: row.draftRevision,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  })
}
export function shareView(
  row: Pick<ShareRow, 'id' | 'note' | 'theme' | 'createdAt' | 'expiresAt' | 'revokedAt'>,
  now: Date,
  revision: number,
) {
  return resumeShareSchema.parse({
    id: row.id,
    revision,
    note: row.note,
    theme: row.theme,
    createdAt: row.createdAt.toISOString(),
    expiresAt: row.expiresAt.toISOString(),
    revokedAt: row.revokedAt?.toISOString() ?? null,
    status: row.revokedAt ? 'revoked' : row.expiresAt <= now ? 'expired' : 'active',
  })
}

export class ResumeStore {
  constructor(
    private readonly database: DataSource,
    private readonly expectedResumeId?: string | null,
    private readonly clock: () => Date = () => new Date(),
  ) {}

  async read(userId: string, signal: AbortSignal) {
    signal.throwIfAborted()
    const row = await this.database.getRepository(ResumeEntity).findOneBy({ ownerUserId: userId })
    signal.throwIfAborted()
    if (this.expectedResumeId) this.checkRecord(row)
    return { resume: row ? resumeView(row) : null }
  }

  async save(userId: string, revision: number, input: ResumeDocument, signal: AbortSignal) {
    const document = resumeDocumentSchema.parse(input)
    return this.write(signal, async manager => {
      const row = await this.lock(manager, userId, signal)
      if (this.expectedResumeId === null && row && revision === 0) this.conflict()
      this.checkRecord(row)
      if ((row?.draftRevision ?? 0) !== revision) this.conflict()
      if (row && isDeepStrictEqual(resumeDocumentSchema.parse(row.draftDocument), document)) return resumeView(row)
      const now = this.clock()
      const saved = await manager.getRepository(ResumeEntity).save({
        id: row?.id ?? randomUUID(),
        ownerUserId: userId,
        draftDocument: document,
        draftRevision: revision + 1,
        createdAt: row?.createdAt ?? now,
        updatedAt: now,
      })
      return resumeView(saved)
    })
  }

  async createShare(
    userId: string,
    revision: number,
    days: number,
    note: string,
    signal: AbortSignal,
    theme: ResumeShareTheme = DEFAULT_RESUME_SHARE_THEME,
  ) {
    const command = resumeShareCommandSchema.safeParse({ expectedRevision: revision, days, note, theme })
    if (!command.success) throw new ResumeError('invalid', '分享参数无效，请检查有效期和备注')
    return this.write(signal, async manager => {
      const row = await this.requireOwned(manager, userId, signal)
      if (row.draftRevision !== revision) this.conflict()
      const document = resumeDocumentSchema.parse(row.draftDocument)
      if (!document.basics.name || !document.basics.title) {
        throw new ResumeError('invalid', '请先填写姓名和职业标题，再生成分享')
      }
      const now = this.clock()
      const snapshots = manager.getRepository(SnapshotEntity)
      const snapshot =
        (await snapshots.findOneBy({ resumeId: row.id, sourceRevision: revision })) ??
        (await snapshots.save({
          id: randomUUID(),
          resumeId: row.id,
          sourceRevision: revision,
          publicDocument: projectPublicDocument(document),
          createdAt: now,
        }))
      const code = randomBytes(32).toString('base64url')
      const share = await manager.getRepository(ShareEntity).save({
        id: randomUUID(),
        resumeId: row.id,
        snapshotId: snapshot.id,
        codeHash: digest(code),
        note: command.data.note,
        theme: command.data.theme,
        createdAt: now,
        expiresAt: new Date(now.getTime() + days * 86400000),
        revokedAt: null,
      })
      return { code, share: shareView(share, now, revision) }
    })
  }

  async listShares(userId: string, page: number, signal: AbortSignal) {
    signal.throwIfAborted()
    return this.database.transaction('REPEATABLE READ', async manager => {
      const resume = await manager.getRepository(ResumeEntity).findOne({
        select: { id: true },
        where: { ownerUserId: userId },
      })
      signal.throwIfAborted()
      this.checkRecord(resume)
      if (!resume) return { items: [], total: 0, page }
      const [rows, total] = await manager.getRepository(ShareEntity).findAndCount({
        where: { resumeId: resume.id },
        relations: { snapshot: true },
        select: {
          id: true,
          resumeId: true,
          snapshotId: true,
          note: true,
          theme: true,
          createdAt: true,
          expiresAt: true,
          revokedAt: true,
          snapshot: { id: true, resumeId: true, sourceRevision: true },
        },
        order: { createdAt: 'DESC', id: 'DESC' },
        take: sharePageSize,
        skip: (page - 1) * sharePageSize,
      })
      signal.throwIfAborted()
      const now = this.clock()
      return {
        items: rows.map(row => {
          if (!row.snapshot) this.missing()
          return shareView(row, now, row.snapshot.sourceRevision)
        }),
        total,
        page,
      }
    })
  }

  async readShare(code: string, signal: AbortSignal) {
    signal.throwIfAborted()
    if (!resumeCodeSchema.safeParse(code).success) this.missing()
    const row = await this.database.getRepository(ShareEntity).findOne({
      where: { codeHash: digest(code), revokedAt: IsNull(), expiresAt: MoreThan(this.clock()) },
      relations: { snapshot: true },
    })
    signal.throwIfAborted()
    if (!row?.snapshot || row.expiresAt <= this.clock()) this.missing()
    return sharedResumeSchema.parse({
      document: row.snapshot.publicDocument,
      theme: row.theme,
      expiresAt: row.expiresAt.toISOString(),
    })
  }

  async revokeShare(userId: string, id: string, signal: AbortSignal) {
    return this.write(signal, async manager => {
      const resume = await this.requireOwned(manager, userId, signal)
      const shares = manager.getRepository(ShareEntity)
      const share = await shares.findOneBy({ id, resumeId: resume.id })
      if (!share) this.missing()
      if (!share.revokedAt) await shares.update({ id, resumeId: resume.id }, { revokedAt: this.clock() })
      return acknowledged
    })
  }

  async revokeAll(userId: string, signal: AbortSignal) {
    return this.write(signal, async manager => {
      const resume = await this.requireOwned(manager, userId, signal)
      await manager
        .getRepository(ShareEntity)
        .update({ resumeId: resume.id, revokedAt: IsNull() }, { revokedAt: this.clock() })
      return acknowledged
    })
  }

  async delete(userId: string, revision: number, signal: AbortSignal) {
    return this.write(signal, async manager => {
      const resume = await this.requireOwned(manager, userId, signal)
      if (resume.draftRevision !== revision) this.conflict()
      await manager.getRepository(ResumeEntity).delete({ id: resume.id, ownerUserId: userId })
      return acknowledged
    })
  }

  private async lock(manager: EntityManager, userId: string, signal: AbortSignal) {
    const row = await manager.getRepository(ResumeEntity).findOne({
      where: { ownerUserId: userId },
      lock: { mode: 'pessimistic_write' },
    })
    signal.throwIfAborted()
    return row
  }

  private checkRecord(row: Pick<ResumeRow, 'id'> | null) {
    if (this.expectedResumeId !== undefined && this.expectedResumeId !== (row?.id ?? null)) workspaceChanged()
  }

  private async requireOwned(manager: EntityManager, userId: string, signal: AbortSignal) {
    const row = await this.lock(manager, userId, signal)
    this.checkRecord(row)
    if (!row) this.missing()
    return row
  }

  private async write<T>(signal: AbortSignal, action: (manager: EntityManager) => Promise<T>): Promise<T> {
    signal.throwIfAborted()
    if (this.expectedResumeId === undefined) throw new ResumeError('precondition', '缺少简历写入条件，请重新打开页面')
    try {
      return await this.database.transaction(async manager => {
        signal.throwIfAborted()
        const result = await action(manager)
        signal.throwIfAborted()
        return result
      })
    } catch (error) {
      if ((error as { driverError?: { code?: string } }).driverError?.code === '23505') this.conflict()
      throw error
    }
  }

  private conflict(): never {
    throw new ResumeError('conflict', '简历已在其他页面更新，当前输入已保留，请先读取最新版本')
  }

  private missing(): never {
    throw new ResumeError('not-found', '此分享或简历已失效，请联系简历所有者')
  }
}
