import { EntitySchema } from 'typeorm'
import { BlogPostEntity } from './post.js'
import { timestamps } from './columns.js'

export type BlogCommentStatus = 'pending' | 'approved' | 'rejected'
export interface BlogCommentRow {
  id: string
  postId: string
  userId: string
  content: string
  ipAddress: string | null
  userAgent: string | null
  ipLocation: string | null
  clientLabel: string | null
  replyContent: string | null
  repliedAt: Date | null
  status: BlogCommentStatus
  createdAt: Date
  updatedAt: Date
  version: number
}

export const BlogCommentEntity = new EntitySchema<BlogCommentRow>({
  name: 'BlogComment',
  tableName: 'blog_comments',
  columns: {
    id: { type: 'uuid', primary: true, generated: 'uuid' },
    postId: { name: 'post_id', type: 'uuid' },
    userId: { name: 'user_id', type: 'uuid' },
    content: { type: 'text' },
    ipAddress: { name: 'ip_address', type: 'varchar', length: 45, nullable: true },
    userAgent: { name: 'user_agent', type: 'varchar', length: 1024, nullable: true },
    ipLocation: { name: 'ip_location', type: 'varchar', length: 200, nullable: true },
    clientLabel: { name: 'client_label', type: 'varchar', length: 160, nullable: true },
    replyContent: { name: 'reply_content', type: 'text', nullable: true },
    repliedAt: { name: 'replied_at', type: 'timestamptz', nullable: true },
    status: { type: 'varchar', length: 16, default: 'pending' },
    version: {
      type: 'integer',
      version: true,
      default: 1,
    },
    ...timestamps,
  },
  foreignKeys: [
    {
      name: 'fk_blog_comments_post',
      target: BlogPostEntity,
      columnNames: ['postId'],
      referencedColumnNames: ['id'],
      onDelete: 'CASCADE',
    },
  ],
  checks: [
    { name: 'chk_blog_comments_status', expression: `"status" IN ('pending', 'approved', 'rejected')` },
    { name: 'chk_blog_comments_version', expression: `"version" > 0` },
    {
      name: 'chk_blog_comments_content_length',
      expression: `char_length(btrim("content", chr(32) || chr(9) || chr(10) || chr(13) || chr(12) || chr(11))) BETWEEN 1 AND 2000`,
    },
    {
      name: 'chk_blog_comments_reply_length',
      expression: `"reply_content" IS NULL OR char_length(btrim("reply_content", chr(32) || chr(9) || chr(10) || chr(13) || chr(12) || chr(11))) BETWEEN 1 AND 2000`,
    },
    {
      name: 'chk_blog_comments_reply_pair',
      expression: `("reply_content" IS NULL AND "replied_at" IS NULL) OR ("reply_content" IS NOT NULL AND "replied_at" IS NOT NULL)`,
    },
  ],
  indices: [
    { name: 'idx_blog_comments_post', columns: ['postId', 'status', 'createdAt', 'id'] },
    { name: 'idx_blog_comments_user', columns: ['userId', 'createdAt', 'id'] },
  ],
})
