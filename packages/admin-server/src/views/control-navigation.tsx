'use client'

// Navigation adapted from the shadcn/ui sidebar-07 block.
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
import FileUser from 'lucide-react/icons/file-user'
import FolderOpen from 'lucide-react/icons/folder-open'
import Frame from 'lucide-react/icons/frame'
import Gamepad2 from 'lucide-react/icons/gamepad-2'
import LayoutGrid from 'lucide-react/icons/layout-grid'
import NotebookPen from 'lucide-react/icons/notebook-pen'
import PanelsTopLeft from 'lucide-react/icons/panels-top-left'
import Settings from 'lucide-react/icons/settings'
import Users from 'lucide-react/icons/users'
import type { NavigationEntry } from './navigation-links.js'

export const overviewLabel = '编排'

const navigationIcons = new Map([
  ['file-text', FileText],
  ['file-user', FileUser],
  ['folder-open', FolderOpen],
  ['frame', Frame],
  ['gamepad-2', Gamepad2],
  ['layout-grid', LayoutGrid],
  ['notebook-pen', NotebookPen],
  ['settings', Settings],
  ['users', Users],
])

interface ControlNavigationProps {
  items: NavigationEntry[]
  overview: string
  overviewCurrent: boolean
  activeId?: string
  activeGroupId?: string
}

export default function ControlNavigation({
  items,
  overview,
  overviewCurrent,
  activeId,
  activeGroupId,
}: ControlNavigationProps) {
  const openGroupId = activeGroupId ?? items.find(item => 'children' in item)?.id

  return (
    <nav aria-label="控制台菜单" className="flex flex-col gap-2">
      <SidebarGroup>
        <SidebarGroupLabel>后台</SidebarGroupLabel>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton asChild tooltip={overviewLabel}>
              <a href={overview} aria-current={overviewCurrent ? 'page' : undefined}>
                <PanelsTopLeft aria-hidden="true" />
                <span>{overviewLabel}</span>
              </a>
            </SidebarMenuButton>
          </SidebarMenuItem>
          {items.map(item => {
            const publishedIcon = navigationIcons.get(item.icon ?? '')
            if ('children' in item) {
              const Icon = publishedIcon ?? FileText
              return (
                <Collapsible key={item.id} asChild defaultOpen={item.id === openGroupId} className="group/collapsible">
                  <SidebarMenuItem>
                    <CollapsibleTrigger asChild>
                      <SidebarMenuButton tooltip={item.title}>
                        <Icon aria-hidden="true" />
                        <span>{item.title}</span>
                        <ChevronRight
                          className="ml-auto transition-transform duration-200 group-data-[state=open]/collapsible:rotate-90"
                          aria-hidden="true"
                        />
                      </SidebarMenuButton>
                    </CollapsibleTrigger>
                    <CollapsibleContent>
                      <SidebarMenuSub>
                        {item.children.map(link => (
                          <SidebarMenuSubItem key={link.id}>
                            <SidebarMenuSubButton
                              href={link.href}
                              aria-current={link.id === activeId ? 'page' : undefined}
                            >
                              <span>{link.title}</span>
                            </SidebarMenuSubButton>
                          </SidebarMenuSubItem>
                        ))}
                      </SidebarMenuSub>
                    </CollapsibleContent>
                  </SidebarMenuItem>
                </Collapsible>
              )
            }

            const Icon = publishedIcon ?? (item.id.startsWith('playground/') ? Gamepad2 : Frame)
            return (
              <SidebarMenuItem key={item.id}>
                <SidebarMenuButton asChild tooltip={item.title}>
                  <a href={item.href} aria-current={item.id === activeId ? 'page' : undefined}>
                    <Icon aria-hidden="true" />
                    <span>{item.title}</span>
                  </a>
                </SidebarMenuButton>
              </SidebarMenuItem>
            )
          })}
        </SidebarMenu>
      </SidebarGroup>
    </nav>
  )
}
