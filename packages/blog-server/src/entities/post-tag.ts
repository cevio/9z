import { EntitySchema } from 'typeorm'
import { BlogPostEntity, type BlogPostRow } from './post.js'
import { BlogTagEntity, type BlogTagRow } from './tag.js'

export interface BlogPostTagRow {
  postId: string
  tagId: string
  post?: BlogPostRow
  tag?: BlogTagRow
}

export const BlogPostTagEntity = new EntitySchema<BlogPostTagRow>({
  name: 'BlogPostTag',
  tableName: 'blog_post_tags',
  columns: {
    postId: { name: 'post_id', type: 'uuid', primary: true },
    tagId: { name: 'tag_id', type: 'uuid', primary: true },
  },
  foreignKeys: [
    {
      name: 'fk_blog_post_tags_post',
      target: BlogPostEntity,
      columnNames: ['postId'],
      referencedColumnNames: ['id'],
      onDelete: 'CASCADE',
    },
    {
      name: 'fk_blog_post_tags_tag',
      target: BlogTagEntity,
      columnNames: ['tagId'],
      referencedColumnNames: ['id'],
      onDelete: 'CASCADE',
    },
  ],
  relations: {
    post: {
      type: 'many-to-one',
      target: 'BlogPost',
      joinColumn: { name: 'post_id' },
      createForeignKeyConstraints: false,
    },
    tag: { type: 'many-to-one', target: 'BlogTag', joinColumn: { name: 'tag_id' }, createForeignKeyConstraints: false },
  },
  indices: [{ name: 'idx_blog_post_tags_tag', columns: ['tagId', 'postId'] }],
})
