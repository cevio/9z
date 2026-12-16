import { gatewayHomPath, gatewayViewPath } from '@9z/gateway-shared/paths'

export const blog = 'blog'
export const blogTitle = '博客'
export const blogHome = 'home'
export const latestPostsTitle = '最新日志'
export const resources = {
  posts: '文章',
  pages: '单页',
  categories: '分类',
  comments: '评论',
  'friend-links': '友链',
} as const
export type Resource = keyof typeof resources
export type ManagementTarget = Resource | 'tags'
export const managePath = (resource: ManagementTarget) => `manage/${resource}`
export const blogPath = (path = blogHome) => gatewayViewPath(blog, path)
export const postPath = ({ slug }: { slug: string }) => blogPath(`posts/${slug}`)
export const blogApi = (path: string) => gatewayHomPath(blog, path)

export function destination(target: string, changes: Record<string, string | undefined>) {
  const [path, query] = target.split('?')
  const params = new URLSearchParams(query)
  for (const [key, value] of Object.entries(changes)) {
    if (value) params.set(key, value)
    else params.delete(key)
  }
  return params.size ? `${path}?${params}` : path
}
