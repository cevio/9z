import { EntitySchema } from 'typeorm'
import { BlogPostEntity } from './post.js'

export interface BlogPostViewMarkRow {
  postId: string
  subjectHash: string
  countedAt: Date
  updatedAt: Date
}

export const BlogPostViewMarkEntity = new EntitySchema<BlogPostViewMarkRow>({
  name: 'BlogPostViewMark',
  tableName: 'blog_post_view_marks',
  columns: {
    postId: { name: 'post_id', type: 'uuid', primary: true },
    subjectHash: { name: 'subject_hash', type: 'varchar', length: 64, primary: true },
    countedAt: { name: 'counted_at', type: 'timestamptz' },
    updatedAt: { name: 'updated_at', type: 'timestamptz', updateDate: true },
  },
  foreignKeys: [
    {
      name: 'fk_blog_post_view_marks_post',
      target: BlogPostEntity,
      columnNames: ['postId'],
      referencedColumnNames: ['id'],
      onDelete: 'CASCADE',
    },
  ],
  checks: [{ name: 'chk_blog_post_view_marks_subject_hash', expression: `char_length("subject_hash") = 64` }],
  indices: [{ name: 'idx_blog_post_view_marks_counted_at', columns: ['countedAt'] }],
})
