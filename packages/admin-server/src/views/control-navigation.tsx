'use client'

import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@9z/ui-shared/collapsible'
import {
  SidebarGroup,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
} from '@9z/ui-shared/sidebar'
import ChevronRight from 'lucide-react/icons/chevron-right'
import FileText from 'lucide-react/icons/file-text'
import Frame from 'lucide-react/icons/frame'
import Gamepad2 from 'lucide-react/icons/gamepad-2'
import LayoutGrid from 'lucide-react/icons/layout-grid'
import type { NavigationLink } from './navigation-links.js'
import './control-navigation.css'

const label = 'min-w-0 wrap-anywhere md:group-data-[state=collapsed]/sidebar:sr-only'

function NavigationGroup({ group, links }: { group: string; links: NavigationLink[] }) {
  if (links.length === 1) {
    const [link] = links
    const Icon = link.id.startsWith('playground/') ? Gamepad2 : Frame
    return (
      <SidebarGroup className="md:group-data-[state=collapsed]/sidebar:hidden">
        <SidebarGroupLabel>{group}</SidebarGroupLabel>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton render={<a href={link.href} />}>
              <Icon aria-hidden="true" />
              <span className="min-w-0 wrap-anywhere">{link.title}</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarGroup>
    )
  }

  return (
    <SidebarGroup className="pt-1 pb-0">
      <SidebarMenu>
        <SidebarMenuItem>
          <Collapsible defaultOpen className="group/navigation">
            <CollapsibleTrigger render={<SidebarMenuButton title={group} />}>
              <FileText aria-hidden="true" />
              <span className={label}>{group}</span>
              <ChevronRight
                aria-hidden="true"
                className="ms-auto motion-safe:transition-transform group-data-open/navigation:rotate-90 md:group-data-[state=collapsed]/sidebar:hidden"
              />
            </CollapsibleTrigger>
            <CollapsibleContent className="md:group-data-[state=collapsed]/sidebar:hidden">
              <SidebarMenuSub>
                {links.map(link => (
                  <SidebarMenuSubItem key={link.id}>
                    <SidebarMenuSubButton href={link.href}>{link.title}</SidebarMenuSubButton>
                  </SidebarMenuSubItem>
                ))}
              </SidebarMenuSub>
            </CollapsibleContent>
          </Collapsible>
        </SidebarMenuItem>
      </SidebarMenu>
    </SidebarGroup>
  )
}

export default function ControlNavigation({ links, overview }: { links: NavigationLink[]; overview: string }) {
  const groups = new Map<string, NavigationLink[]>()
  for (const link of links) {
    const group = groups.get(link.group)
    if (group) group.push(link)
    else groups.set(link.group, [link])
  }

  return (
    <nav aria-label="控制台菜单">
      <SidebarGroup className="pb-0">
        <SidebarGroupLabel>后台管理</SidebarGroupLabel>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton render={<a href={overview} />} isActive aria-current="page" title="总览">
              <LayoutGrid aria-hidden="true" />
              <span className={label}>总览</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarGroup>
      {[...groups].map(([group, links]) => (
        <NavigationGroup key={group} group={group} links={links} />
      ))}
    </nav>
  )
}
