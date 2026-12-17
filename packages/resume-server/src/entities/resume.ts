import { EntitySchema } from 'typeorm'
import {
  DEFAULT_RESUME_SHARE_THEME,
  type ResumeDocument,
  type ResumePublicDocument,
  type ResumeShareTheme,
} from '../protocol/contracts.js'

export interface ResumeRow {
  id: string
  ownerUserId: string
  draftDocument: ResumeDocument
  draftRevision: number
  createdAt: Date
  updatedAt: Date
}
export interface SnapshotRow {
  id: string
  resumeId: string
  sourceRevision: number
  publicDocument: ResumePublicDocument
  createdAt: Date
}
export interface ShareRow {
  id: string
  resumeId: string
  snapshotId: string
  codeHash: string
  note: string
  theme: ResumeShareTheme
  createdAt: Date
  expiresAt: Date
  revokedAt: Date | null
  snapshot?: SnapshotRow
}
export const ResumeEntity = new EntitySchema<ResumeRow>({
  name: 'Resume',
  tableName: 'resumes',
  columns: {
    id: { type: 'uuid', primary: true },
    ownerUserId: { name: 'owner_user_id', type: 'uuid', unique: true },
    draftDocument: { name: 'draft_document', type: 'jsonb' },
    draftRevision: { name: 'draft_revision', type: 'integer' },
    createdAt: { name: 'created_at', type: 'timestamptz' },
    updatedAt: { name: 'updated_at', type: 'timestamptz' },
  },
})
export const SnapshotEntity = new EntitySchema<SnapshotRow>({
  name: 'ResumeSnapshot',
  tableName: 'resume_snapshots',
  columns: {
    id: { type: 'uuid', primary: true },
    resumeId: { name: 'resume_id', type: 'uuid' },
    sourceRevision: { name: 'source_revision', type: 'integer' },
    publicDocument: { name: 'public_document', type: 'jsonb' },
    createdAt: { name: 'created_at', type: 'timestamptz' },
  },
  uniques: [{ columns: ['resumeId', 'sourceRevision'] }, { columns: ['resumeId', 'id'] }],
  foreignKeys: [
    {
      target: ResumeEntity,
      columnNames: ['resumeId'],
      referencedColumnNames: ['id'],
      onDelete: 'CASCADE',
    },
  ],
})
export const ShareEntity = new EntitySchema<ShareRow>({
  name: 'ResumeShare',
  tableName: 'resume_shares',
  columns: {
    id: { type: 'uuid', primary: true },
    resumeId: { name: 'resume_id', type: 'uuid' },
    snapshotId: { name: 'snapshot_id', type: 'uuid' },
    codeHash: { name: 'code_hash', type: 'varchar', length: 64, unique: true },
    note: { type: 'varchar', length: 120 },
    theme: { type: 'varchar', length: 24, default: DEFAULT_RESUME_SHARE_THEME },
    createdAt: { name: 'created_at', type: 'timestamptz' },
    expiresAt: { name: 'expires_at', type: 'timestamptz' },
    revokedAt: { name: 'revoked_at', type: 'timestamptz', nullable: true },
  },
  indices: [{ columns: ['resumeId', 'createdAt', 'id'] }, { columns: ['resumeId', 'snapshotId'] }],
  foreignKeys: [
    {
      target: SnapshotEntity,
      columnNames: ['resumeId', 'snapshotId'],
      referencedColumnNames: ['resumeId', 'id'],
      onDelete: 'CASCADE',
    },
  ],
  relations: {
    snapshot: {
      type: 'many-to-one',
      target: 'ResumeSnapshot',
      joinColumn: [
        { name: 'resume_id', referencedColumnName: 'resumeId' },
        { name: 'snapshot_id', referencedColumnName: 'id' },
      ],
      createForeignKeyConstraints: false,
    },
  },
})
export const resumeEntities = [ResumeEntity, SnapshotEntity, ShareEntity]
