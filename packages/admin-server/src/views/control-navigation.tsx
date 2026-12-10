'use client'

import { ButtonLink } from '@9z/ui-shared/button-link'
import type { NavigationLink } from './navigation-links.js'
import './control-navigation.css'

export default function ControlNavigation({ links }: { links: NavigationLink[] }) {
  const groups = new Map<string, NavigationLink[]>()
  for (const link of links) {
    const group = groups.get(link.group)
    if (group) group.push(link)
    else groups.set(link.group, [link])
  }

  return (
    <nav className="grid gap-5" aria-label="控制台">
      {[...groups].map(([group, links]) => (
        <section key={group} className="grid gap-2">
          <h2 className="m-0 text-xs font-medium text-muted-foreground wrap-anywhere">{group}</h2>
          <ul className="m-0 grid list-none gap-1 p-0">
            {links.map(link => (
              <li key={link.id}>
                <ButtonLink
                  href={link.href}
                  variant="ghost"
                  size="sm"
                  className="box-border h-auto min-h-8 w-full justify-start text-start wrap-anywhere whitespace-normal"
                >
                  {link.title}
                </ButtonLink>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </nav>
  )
}
