'use client'

import { Button } from '@9z/ui-shared/button'
import { ButtonLink } from '@9z/ui-shared/button-link'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@9z/ui-shared/collapsible'
import ChevronRight from 'lucide-react/icons/chevron-right'
import Folder from 'lucide-react/icons/folder'
import LayoutGrid from 'lucide-react/icons/layout-grid'
import type { NavigationLink } from './navigation-links.js'
import './control-navigation.css'

const row =
  'box-border h-auto min-h-11 w-full justify-start gap-2 px-2 text-start wrap-anywhere whitespace-normal md:min-h-8 md:group-data-[state=collapsed]/sidebar:size-8 md:group-data-[state=collapsed]/sidebar:justify-center md:group-data-[state=collapsed]/sidebar:p-0'
const label = 'min-w-0 md:group-data-[state=collapsed]/sidebar:sr-only'

export default function ControlNavigation({ links, overview }: { links: NavigationLink[]; overview: string }) {
  const groups = new Map<string, NavigationLink[]>()
  for (const link of links) {
    const group = groups.get(link.group)
    if (group) group.push(link)
    else groups.set(link.group, [link])
  }

  return (
    <nav className="p-2" aria-label="控制台菜单">
      <h2 className="m-0 flex h-8 items-center px-2 text-xs font-medium text-muted-foreground md:group-data-[state=collapsed]/sidebar:hidden">
        后台管理
      </h2>
      <ul className="m-0 grid list-none gap-1 p-0">
        <li>
          <ButtonLink href={overview} variant="secondary" className={row} aria-current="page" title="总览">
            <LayoutGrid aria-hidden="true" />
            <span className={label}>总览</span>
          </ButtonLink>
        </li>
        {[...groups].map(([group, items]) => (
          <li key={group}>
            <Collapsible defaultOpen className="group/navigation">
              <CollapsibleTrigger
                render={
                  <Button
                    variant="ghost"
                    className={`${row} cursor-pointer aria-expanded:bg-transparent hover:aria-expanded:bg-muted`}
                    title={group}
                  />
                }
              >
                <Folder aria-hidden="true" />
                <span className={label}>{group}</span>
                <ChevronRight
                  aria-hidden="true"
                  className="ms-auto motion-safe:transition-transform group-data-open/navigation:rotate-90 md:group-data-[state=collapsed]/sidebar:hidden"
                />
              </CollapsibleTrigger>
              <CollapsibleContent className="md:group-data-[state=collapsed]/sidebar:hidden">
                <ul className="mx-3.75 my-0 grid list-none gap-1 border-0 border-s border-solid border-border px-2 py-0.5">
                  {items.map(link => (
                    <li key={link.id}>
                      <ButtonLink
                        href={link.href}
                        variant="ghost"
                        className="box-border h-auto min-h-10 w-full justify-start px-2 text-start wrap-anywhere whitespace-normal md:min-h-7"
                      >
                        {link.title}
                      </ButtonLink>
                    </li>
                  ))}
                </ul>
              </CollapsibleContent>
            </Collapsible>
          </li>
        ))}
      </ul>
    </nav>
  )
}
