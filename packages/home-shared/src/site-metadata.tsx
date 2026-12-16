import type { SiteInfo } from './site.js'

export function SiteMetadata({
  site,
  title,
  path,
  summary,
  detail,
  article,
}: {
  site: SiteInfo
  title: string
  path?: string
  summary?: string | null
  detail?: boolean
  article?: boolean
}) {
  const description = summary || site.description || (path ? title : '')
  const shareTitle = detail ? title : site.shareTitle || title
  const shareDescription = summary || site.shareDescription || description
  const url = site.url && (path ? new URL(path, site.url).href : site.url)
  return (
    <>
      {url && <link rel="canonical" href={url} />}
      {url && <meta property="og:url" content={url} />}
      {description && <meta name="description" content={description} />}
      {!!site.keywords.length && <meta name="keywords" content={site.keywords.join(', ')} />}
      <meta property="og:site_name" content={site.name} />
      <meta property="og:type" content={article ? 'article' : 'website'} />
      <meta property="og:title" content={shareTitle} />
      {shareDescription && <meta property="og:description" content={shareDescription} />}
      <meta name="twitter:card" content="summary" />
      <meta name="twitter:title" content={shareTitle} />
      {shareDescription && <meta name="twitter:description" content={shareDescription} />}
    </>
  )
}
