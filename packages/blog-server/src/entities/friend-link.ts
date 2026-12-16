import { EntitySchema } from 'typeorm'
import { timestamps } from './columns.js'

export interface BlogFriendLinkRow {
  id: string
  name: string
  url: string
  description: string | null
  logoUrl: string | null
  enabled: boolean
  sortOrder: number
  createdAt: Date
  updatedAt: Date
}

export const BlogFriendLinkEntity = new EntitySchema<BlogFriendLinkRow>({
  name: 'BlogFriendLink',
  tableName: 'blog_friend_links',
  columns: {
    id: { type: 'uuid', primary: true, generated: 'uuid' },
    name: { type: 'varchar', length: 100 },
    url: { type: 'varchar', length: 2048, unique: true },
    description: { type: 'varchar', length: 500, nullable: true },
    logoUrl: { name: 'logo_url', type: 'varchar', length: 2048, nullable: true },
    enabled: { type: 'boolean', default: true },
    sortOrder: { name: 'sort_order', type: 'integer', default: 0 },
    ...timestamps,
  },
  indices: [{ name: 'idx_blog_friend_links_public', columns: ['enabled', 'sortOrder', 'id'] }],
})
