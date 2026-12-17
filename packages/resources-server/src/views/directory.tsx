import { Styles } from './styles.js'
import type { ResourcesInitial } from '../protocol/views.js'
import { projectPath, categoryPath } from '../protocol/routes.js'
import ResourcesApp from './resources-app.js'

export default function Directory({ input }: { input: ResourcesInitial }) {
  if (input.status === 'missing' || input.status === 'unavailable')
    return (
      <>
        <Styles key="styles" />
        <title key="title">{input.status === 'missing' ? '资源不存在' : '资源暂时无法打开'}</title>
        <meta key="robots" name="robots" content="noindex, nofollow" />
        <ResourcesApp key="page" initial={input} />
      </>
    )
  const { project, query } = input.data
  const category = input.status === 'category' ? input.data.category : undefined
  const title = category ? `${category.name} | ${project.name}` : project.name
  const description = category?.description || project.description || '发现与收藏值得一看的好资源。'
  const canonical =
    input.status === 'category'
      ? categoryPath(project.slug, input.data.category.slug, { page: input.data.page, size: input.data.size })
      : projectPath(project.slug)
  return (
    <>
      <Styles key="styles" />
      <title key="title">{title}</title>
      <meta key="description" name="description" content={description} />
      <link key="canonical" rel="canonical" href={canonical} />
      <meta key="robots" name="robots" content={query ? 'noindex, follow' : 'index, follow'} />
      <meta key="type" property="og:type" content="website" />
      <meta key="site" property="og:site_name" content={project.name} />
      <meta key="og-title" property="og:title" content={title} />
      <meta key="og-description" property="og:description" content={description} />
      <ResourcesApp key={canonical + query} initial={input} />
    </>
  )
}
