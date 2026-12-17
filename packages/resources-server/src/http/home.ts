import { homeControllers } from '@9z/home-shared/publisher'
import { categoryPath, projectPath, resourceSearch } from '../protocol/routes.js'

export const home = homeControllers(
  ctx => ctx.resourceView.home,
  async (ctx, id, signal) => {
    const read = ctx.models.resourceDirectory.home
    const input = read.inputSchema.safeParse({ id })
    if (!input.success) return null
    const content = await read(input.data, { caller: null, signal })
    if (!content) return null
    const { project, sections } = content
    return {
      title: project.name,
      data: {
        kind: 'groups',
        more: { title: '查看全部', href: projectPath(project.slug) },
        items: sections.map(({ category, items }) => ({
          title: category.name,
          href: categoryPath(project.slug, category.slug),
          items: items.map(({ id, title, description, badge, coverUrl, direct }) => ({
            id,
            title,
            href: direct
              ? new URL(direct.url).href
              : categoryPath(project.slug, category.slug, { query: resourceSearch(title) }),
            ...(description && { description }),
            ...(badge && { badge }),
            ...(project.supportsImages && coverUrl && { cover: new URL(coverUrl).href }),
          })),
        })),
      },
    }
  },
)
