import { EntitySchema } from 'typeorm'
import { BlogCategoryEntity } from './category.js'
import type { BlogPostTagRow } from './post-tag.js'
import { timestamps } from './columns.js'

export type BlogPostStatus = 'draft' | 'published' | 'archived'
export interface BlogPostRow {
  id: string
  categoryId: string
  title: string
  slug: string
  summary: string | null
  coverUrl: string | null
  content: string
  status: BlogPostStatus
  publishedAt: Date | null
  createdAt: Date
  updatedAt: Date
  viewCount: number
  version: number
  postTags?: BlogPostTagRow[]
}

export const BlogPostEntity = new EntitySchema<BlogPostRow>({
  name: 'BlogPost',
  tableName: 'blog_posts',
  columns: {
    id: { type: 'uuid', primary: true, generated: 'uuid' },
    categoryId: { name: 'category_id', type: 'uuid' },
    title: { type: 'varchar', length: 200 },
    slug: { type: 'varchar', length: 200, unique: true },
    summary: { type: 'varchar', length: 500, nullable: true },
    coverUrl: { name: 'cover_url', type: 'varchar', length: 2048, nullable: true },
    content: { type: 'text' },
    status: { type: 'varchar', length: 16, default: 'draft' },
    publishedAt: { name: 'published_at', type: 'timestamptz', nullable: true },
    viewCount: { name: 'view_count', type: 'integer', default: 0 },
    version: {
      type: 'integer',
      version: true,
      default: 1,
    },
    ...timestamps,
  },
  foreignKeys: [
    {
      name: 'fk_blog_posts_category',
      target: BlogCategoryEntity,
      columnNames: ['categoryId'],
      referencedColumnNames: ['id'],
      onDelete: 'RESTRICT',
    },
  ],
  checks: [
    { name: 'chk_blog_posts_status', expression: `"status" IN ('draft', 'published', 'archived')` },
    { name: 'chk_blog_posts_content_length', expression: `char_length("content") BETWEEN 1 AND 1000000` },
    { name: 'chk_blog_posts_view_count', expression: `"view_count" >= 0` },
    { name: 'chk_blog_posts_version', expression: `"version" > 0` },
    {
      name: 'chk_blog_posts_published_at',
      expression: `("status" = 'published' AND "published_at" IS NOT NULL) OR ("status" = 'draft' AND "published_at" IS NULL) OR "status" = 'archived'`,
    },
  ],
  relations: {
    postTags: { type: 'one-to-many', target: 'BlogPostTag', inverseSide: 'post' },
  },
  indices: [
    { name: 'idx_blog_posts_public', columns: ['status', 'publishedAt', 'id'] },
    { name: 'idx_blog_posts_category', columns: ['categoryId', 'status', 'publishedAt', 'id'] },
  ],
})
