import { EntitySchema } from 'typeorm'
import { timestamps } from './columns.js'

export interface BlogCategoryRow {
  id: string
  name: string
  slug: string
  description: string | null
  sortOrder: number
  createdAt: Date
  updatedAt: Date
}

export const BlogCategoryEntity = new EntitySchema<BlogCategoryRow>({
  name: 'BlogCategory',
  tableName: 'blog_categories',
  columns: {
    id: { type: 'uuid', primary: true, generated: 'uuid' },
    name: { type: 'varchar', length: 100, unique: true },
    slug: { type: 'varchar', length: 120, unique: true },
    description: { type: 'varchar', length: 500, nullable: true },
    sortOrder: { name: 'sort_order', type: 'integer', default: 0 },
    ...timestamps,
  },
  indices: [{ name: 'idx_blog_categories_sort', columns: ['sortOrder', 'id'] }],
})
