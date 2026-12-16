import { scopeCatalog } from '@9z/user-center-shared/scopes'
import { blog } from './routes.js'

const postScopes = {
  read: 'blog:posts:read',
  write: 'blog:posts:write',
  publish: 'blog:posts:publish',
  delete: 'blog:posts:delete',
} as const
export const postOperationScopes = {
  list: postScopes.read,
  read: postScopes.read,
  create: postScopes.write,
  audit: postScopes.write,
  update: postScopes.write,
  archive: postScopes.publish,
  publish: postScopes.publish,
  delete: postScopes.delete,
} as const
export const catalog = scopeCatalog.parse({
  namespace: blog,
  revision: 1,
  title: '博客管理',
  permissions: [
    {
      scope: postScopes.read,
      title: '查看文章',
      description: '读取文章列表及草稿内容',
      delegable: true,
      risk: 'normal',
    },
    {
      scope: postScopes.write,
      title: '编辑草稿',
      description: '创建文章、审查内容和修改草稿',
      delegable: true,
      risk: 'normal',
    },
    {
      scope: postScopes.publish,
      title: '发布和归档',
      description: '公开文章或将文章归档',
      delegable: true,
      risk: 'high',
    },
    {
      scope: postScopes.delete,
      title: '删除文章',
      description: '永久删除未发布或已归档的文章',
      delegable: true,
      risk: 'high',
    },
  ],
})
