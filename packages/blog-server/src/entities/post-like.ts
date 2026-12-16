import { EntitySchema } from 'typeorm'
import { BlogPostEntity } from './post.js'

export interface BlogPostLikeRow {
  postId: string
  userId: string
  createdAt: Date
}

export const BlogPostLikeEntity = new EntitySchema<BlogPostLikeRow>({
  name: 'BlogPostLike',
  tableName: 'blog_post_likes',
  columns: {
    postId: { name: 'post_id', type: 'uuid', primary: true },
    userId: { name: 'user_id', type: 'uuid', primary: true },
    createdAt: { name: 'created_at', type: 'timestamptz', createDate: true },
  },
  foreignKeys: [
    {
      name: 'fk_blog_post_likes_post',
      target: BlogPostEntity,
      columnNames: ['postId'],
      referencedColumnNames: ['id'],
      onDelete: 'CASCADE',
    },
  ],
  indices: [{ name: 'idx_blog_post_likes_user', columns: ['userId', 'createdAt'] }],
})
