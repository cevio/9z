import { EntitySchema } from 'typeorm'
import type { BlogPostStatus } from './post.js'
import { timestamps } from './columns.js'
import { blogPagePositionSchema, type BlogPagePosition } from '../protocol/inputs.js'

export interface BlogPageRow {
  id: string
  title: string
  slug: string
  summary: string
  content: string
  status: BlogPostStatus
  position: BlogPagePosition | null
  sortOrder: number
  publishedAt: Date | null
  createdAt: Date
  updatedAt: Date
  version: number
}

export const BlogPageEntity = new EntitySchema<BlogPageRow>({
  name: 'BlogPage',
  tableName: 'blog_pages',
  columns: {
    id: { type: 'uuid', primary: true, generated: 'uuid' },
    title: { type: 'varchar', length: 200 },
    slug: { type: 'varchar', length: 200, unique: true },
    summary: { type: 'varchar', length: 500 },
    content: { type: 'text' },
    status: { type: 'varchar', length: 16, default: 'draft' },
    position: { type: 'varchar', length: 16, nullable: true },
    sortOrder: { name: 'sort_order', type: 'integer', default: 0 },
    publishedAt: { name: 'published_at', type: 'timestamptz', nullable: true },
    version: {
      type: 'integer',
      version: true,
      default: 1,
    },
    ...timestamps,
  },
  checks: [
    { name: 'chk_blog_pages_status', expression: `"status" IN ('draft', 'published', 'archived')` },
    {
      // TypeORM compares check names, so widening the allowed values needs a new name.
      name: 'chk_blog_pages_position_with_both',
      expression: `"position" IS NULL OR "position" IN (${blogPagePositionSchema.options.map(position => `'${position}'`).join(', ')})`,
    },
    { name: 'chk_blog_pages_content_length', expression: `char_length("content") BETWEEN 1 AND 1000000` },
    { name: 'chk_blog_pages_version', expression: `"version" > 0` },
    {
      name: 'chk_blog_pages_published_at',
      expression: `("status" = 'published' AND "published_at" IS NOT NULL) OR ("status" = 'draft' AND "published_at" IS NULL) OR "status" = 'archived'`,
    },
  ],
  indices: [{ name: 'idx_blog_pages_public', columns: ['status', 'position', 'sortOrder', 'id'] }],
})
