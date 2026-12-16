import { EntitySchema } from 'typeorm'
import type { BlogPostTagRow } from './post-tag.js'
import { timestamps } from './columns.js'

export interface BlogTagRow {
  id: string
  name: string
  slug: string
  createdAt: Date
  updatedAt: Date
  postTags?: BlogPostTagRow[]
}

export const BlogTagEntity = new EntitySchema<BlogTagRow>({
  name: 'BlogTag',
  tableName: 'blog_tags',
  columns: {
    id: { type: 'uuid', primary: true, generated: 'uuid' },
    name: { type: 'varchar', length: 100, unique: true },
    slug: { type: 'varchar', length: 120, unique: true },
    ...timestamps,
  },
  relations: {
    postTags: { type: 'one-to-many', target: 'BlogPostTag', inverseSide: 'tag' },
  },
})
