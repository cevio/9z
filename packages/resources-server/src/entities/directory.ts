import type { Permission } from '../protocol/permissions.js'
import { EntitySchema } from 'typeorm'
import type { ResourceProject, ResourceCategory, ResourceEntry } from '../protocol/schema.js'

type Persisted<T> = Omit<T, 'createdAt' | 'updatedAt'> & { createdAt: Date; updatedAt: Date }
export type ProjectRow = Persisted<ResourceProject>
export type CategoryRow = Persisted<ResourceCategory>
export type ResourceRow = Persisted<ResourceEntry>

const timestamps = {
  createdAt: { name: 'created_at', type: 'timestamptz' },
  updatedAt: { name: 'updated_at', type: 'timestamptz' },
} as const
export const ProjectEntity = new EntitySchema<ProjectRow>({
  name: 'ResourcesProject',
  tableName: 'resource_projects',
  columns: {
    id: { type: 'uuid', primary: true },
    slug: { type: 'varchar', length: 80, unique: true },
    name: { type: 'varchar', length: 80 },
    description: { type: 'varchar', length: 1000 },
    headline: { type: 'varchar', length: 100, nullable: true },
    actionLabel: { name: 'action_label', type: 'varchar', length: 20, nullable: true },
    supportsImages: { name: 'supports_images', type: 'boolean' },
    themeColor: { name: 'theme_color', type: 'varchar', length: 7 },
    previewLimit: { name: 'preview_limit', type: 'integer' },
    enabled: { type: 'boolean' },
    sortOrder: { name: 'sort_order', type: 'integer' },
    ...timestamps,
  },
})
export const CategoryEntity = new EntitySchema<CategoryRow>({
  name: 'ResourcesCategory',
  tableName: 'resource_categories',
  columns: {
    id: { type: 'uuid', primary: true },
    projectId: { name: 'project_id', type: 'uuid' },
    slug: { type: 'varchar', length: 80 },
    name: { type: 'varchar', length: 80 },
    description: { type: 'varchar', length: 1000 },
    enabled: { type: 'boolean' },
    sortOrder: { name: 'sort_order', type: 'integer' },
    ...timestamps,
  },
  uniques: [{ columns: ['projectId', 'slug'] }],
  indices: [{ columns: ['projectId', 'sortOrder', 'createdAt', 'id'] }],
  foreignKeys: [
    { target: 'ResourcesProject', columnNames: ['projectId'], referencedColumnNames: ['id'], onDelete: 'RESTRICT' },
  ],
})
export const ResourceEntity = new EntitySchema<ResourceRow>({
  name: 'ResourcesEntry',
  tableName: 'resource_entries',
  columns: {
    id: { type: 'uuid', primary: true },
    categoryId: { name: 'category_id', type: 'uuid' },
    title: { type: 'varchar', length: 160 },
    description: { type: 'varchar', length: 1000 },
    coverUrl: { name: 'cover_url', type: 'varchar', length: 2048, nullable: true },
    badge: { type: 'varchar', length: 32, nullable: true },
    links: { type: 'jsonb' },
    enabled: { type: 'boolean' },
    sortOrder: { name: 'sort_order', type: 'integer' },
    ...timestamps,
  },
  indices: [{ columns: ['categoryId', 'enabled', 'sortOrder', 'createdAt', 'id'] }],
  foreignKeys: [
    { target: 'ResourcesCategory', columnNames: ['categoryId'], referencedColumnNames: ['id'], onDelete: 'RESTRICT' },
  ],
})

export const MemberEntity = new EntitySchema<{ projectId: string; userId: string; permissions: Permission[] }>({
  name: 'ResourceMember',
  tableName: 'resource_members',
  columns: {
    projectId: { name: 'project_id', type: 'uuid', primary: true },
    userId: { name: 'user_id', type: 'uuid', primary: true },
    permissions: { type: 'text', array: true },
  },
  indices: [{ columns: ['userId'] }],
  foreignKeys: [
    { target: 'ResourcesProject', columnNames: ['projectId'], referencedColumnNames: ['id'], onDelete: 'CASCADE' },
  ],
})
export const resourceEntities = [ProjectEntity, CategoryEntity, ResourceEntity, MemberEntity]
