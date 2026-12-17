import { EntitySchema } from 'typeorm'
import { type Format, type Playback, maxFilenameLength, maxTagLength } from '../protocol/media.js'
type Owned = { id: string; owner: string; createdAt: Date }
type FileInfo = Owned & { filename: string; mediaType: Format; size: number; sha256: string }
export type UploadRow = FileInfo & {
  offset: number
  active: string | null
  status: 'uploading' | 'ready' | 'failed'
  mediaId: string | null
  updatedAt: Date
}
export type ItemRow = FileInfo & {
  width: number | null
  height: number | null
  playback: Playback
  changed: Date
  playbackSize: number | null
  playbackHash: string | null
  deleted: Date | null
  cleaned: Date | null
  shareId: string | null
  recommendedAt: Date | null
  path: string
}
const date = { type: 'timestamptz', precision: 3 } as const
const size = {
  type: 'bigint',
  transformer: { to: (n: number | null) => n, from: (n: string | null) => (n === null ? null : Number(n)) },
} as const
const user = { type: 'uuid', name: 'owner_user_id' } as const
const owned = { id: { primary: true, type: 'uuid' }, owner: user, createdAt: { ...date, name: 'created_at' } } as const
const hash = { type: 'varchar', length: 64 } as const
const file = {
  ...owned,
  filename: { type: 'varchar', length: maxFilenameLength },
  mediaType: { type: 'varchar', name: 'media_type', length: 32 },
  size,
  sha256: hash,
} as const
export const Grant = new EntitySchema<{ owner: string }>({
  name: 'MediaGrant',
  tableName: 'media_grants',
  columns: { owner: { ...user, primary: true } },
})
export const Upload = new EntitySchema<UploadRow>({
  name: 'MediaUpload',
  tableName: 'media_uploads',
  columns: {
    ...file,
    offset: size,
    active: { ...hash, name: 'active_content_sha256', nullable: true },
    status: { type: 'varchar', length: 16 },
    mediaId: { name: 'media_id', type: 'uuid', nullable: true },
    updatedAt: { ...date, name: 'updated_at' },
  },
  uniques: [{ columns: ['owner', 'active'] }],
  indices: [{ columns: ['status', 'updatedAt'] }, { columns: ['owner', 'status', 'updatedAt'] }],
})
const dimension = { type: 'integer', nullable: true } as const
export const Item = new EntitySchema<ItemRow>({
  name: 'MediaItem',
  tableName: 'media_items',
  columns: {
    ...file,
    width: dimension,
    height: dimension,
    playback: { name: 'playback_status', type: 'varchar', length: 16 },
    changed: { ...date, name: 'playback_updated_at' },
    playbackSize: { ...size, name: 'playback_size', nullable: true },
    playbackHash: { ...hash, name: 'playback_sha256', nullable: true },
    deleted: { ...date, name: 'deleted_at', nullable: true },
    cleaned: { ...date, name: 'deletion_completed_at', nullable: true },
    recommendedAt: { ...date, name: 'recommended_at', nullable: true },
    shareId: { type: 'uuid', name: 'share_id', unique: true, nullable: true },
    path: { type: 'text', name: 'storage_path', unique: true },
  },
  indices: [
    { columns: ['owner', 'createdAt', 'id'] },
    { columns: ['owner', 'sha256'] },
    { columns: ['playback', 'changed'] },
    { columns: ['playback', 'recommendedAt', 'id'], where: 'recommended_at IS NOT NULL' },
  ],
})
export type TagRow = Owned & { name: string; normalized: string; imageCount: number; videoCount: number }
export const Tag = new EntitySchema<TagRow>({
  name: 'MediaTag',
  tableName: 'media_tags',
  columns: {
    ...owned,
    name: { type: 'varchar', length: maxTagLength },
    normalized: { type: 'text', name: 'normalized_name' },
    imageCount: { type: 'integer', name: 'image_count' },
    videoCount: { type: 'integer', name: 'video_count' },
  },
  uniques: [{ columns: ['owner', 'normalized'] }],
})
export const Link = new EntitySchema<{ mediaId: string; tagId: string }>({
  name: 'MediaLink',
  tableName: 'media_tag_assignments',
  columns: {
    mediaId: { type: 'uuid', name: 'media_id', primary: true },
    tagId: { type: 'uuid', name: 'tag_id', primary: true },
  },
  indices: [{ columns: ['tagId'] }],
  foreignKeys: [
    { target: 'MediaItem', columnNames: ['mediaId'], referencedColumnNames: ['id'], onDelete: 'CASCADE' },
    { target: 'MediaTag', columnNames: ['tagId'], referencedColumnNames: ['id'], onDelete: 'CASCADE' },
  ],
})
export const Volume = new EntitySchema<{ id: number; root: string; token: string }>({
  name: 'MediaVolume',
  tableName: 'media_volume',
  columns: { id: { type: 'integer', primary: true }, root: { type: 'text' }, token: { type: 'uuid' } },
})
