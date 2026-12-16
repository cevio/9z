'use client'

import { Button } from '@9z/ui-shared/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@9z/ui-shared/collapsible'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@9z/ui-shared/tabs'
import { useEffect, useState, type ReactNode } from 'react'
import type { ArticleHeading } from './reading.js'

function Contents({ headings }: { headings: ArticleHeading[] }) {
  return (
    <nav className="flex flex-col gap-3 py-3 text-sm/relaxed" aria-label="文章目录">
      {headings.map(({ id, level, title }) => (
        <a className={level === 3 ? 'pl-5 text-muted-foreground' : undefined} key={id} href={`#${id}`}>
          {title}
        </a>
      ))}
    </nav>
  )
}

export function Article({
  headings,
  discovery,
  children,
  comments,
  header,
}: {
  headings: ArticleHeading[]
  discovery: ReactNode
  header: ReactNode
  children: ReactNode
  comments: ReactNode
}) {
  const [desktop, setDesktop] = useState(false)
  useEffect(() => {
    const media = matchMedia('(min-width: 64rem)')
    function update() {
      setDesktop(media.matches)
    }
    update()
    media.addEventListener('change', update)
    return () => media.removeEventListener('change', update)
  }, [])
  const directory = headings.length > 0 && <Contents headings={headings} />
  return (
    <div className="grid items-start gap-10 lg:grid-cols-[minmax(0,3fr)_minmax(0,1fr)]">
      <div className="min-w-0">
        <article>
          {header}
          {!desktop && directory && (
            <Collapsible className="my-5">
              <CollapsibleTrigger asChild>
                <Button variant="outline">文章目录</Button>
              </CollapsibleTrigger>
              <CollapsibleContent>{directory}</CollapsibleContent>
            </Collapsible>
          )}
          {children}
        </article>
        {!desktop && <aside className="my-10">{discovery}</aside>}
        {comments}
      </div>
      {desktop && (
        <aside className="sticky top-24 max-h-[calc(100dvh-7rem)] overflow-y-auto">
          {directory ? (
            <Tabs defaultValue="contents">
              <TabsList aria-label="阅读辅助">
                <TabsTrigger value="contents">目录</TabsTrigger>
                <TabsTrigger value="discovery">内容发现</TabsTrigger>
              </TabsList>
              <TabsContent value="contents">{directory}</TabsContent>
              <TabsContent value="discovery">{discovery}</TabsContent>
            </Tabs>
          ) : (
            discovery
          )}
        </aside>
      )}
    </div>
  )
}
