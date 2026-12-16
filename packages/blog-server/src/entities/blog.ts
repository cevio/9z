import { BlogCategoryEntity } from './category.js'
import { BlogPostEntity } from './post.js'
import { BlogTagEntity } from './tag.js'
import { BlogPostTagEntity } from './post-tag.js'
import { BlogPostViewMarkEntity } from './post-view-mark.js'
import { BlogPostLikeEntity } from './post-like.js'
import { BlogCommentEntity } from './comment.js'
import { BlogFriendLinkEntity } from './friend-link.js'
import { BlogPageEntity } from './page.js'

export const blogEntities = [
  BlogCategoryEntity,
  BlogPostEntity,
  BlogTagEntity,
  BlogPostTagEntity,
  BlogPostViewMarkEntity,
  BlogPostLikeEntity,
  BlogCommentEntity,
  BlogFriendLinkEntity,
  BlogPageEntity,
] as const
