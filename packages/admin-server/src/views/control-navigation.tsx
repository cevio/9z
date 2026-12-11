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
import Frame from 'lucide-react/icons/frame'
import Gamepad2 from 'lucide-react/icons/gamepad-2'
import LayoutGrid from 'lucide-react/icons/layout-grid'
import type { NavigationEntry } from './navigation-links.js'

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
        <SidebarGroupLabel>后台管理</SidebarGroupLabel>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton
              render={<a href={overview} />}
              aria-current={overviewCurrent ? 'page' : undefined}
              tooltip="总览"
            >
              <LayoutGrid aria-hidden="true" />
              <span>总览</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
          {items.map(item => {
            if ('children' in item) {
              return (
                <Collapsible
                  key={item.id}
                  render={<SidebarMenuItem />}
                  defaultOpen={item.id === openGroupId}
                  className="group/collapsible"
                >
                  <CollapsibleTrigger render={<SidebarMenuButton tooltip={item.title} />}>
                    <FileText aria-hidden="true" />
                    <span>{item.title}</span>
                    <ChevronRight
                      className="ml-auto transition-transform duration-200 group-data-open/collapsible:rotate-90"
                      aria-hidden="true"
                    />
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
                </Collapsible>
              )
            }

            const Icon = item.id.startsWith('playground/') ? Gamepad2 : Frame
            return (
              <SidebarMenuItem key={item.id}>
                <SidebarMenuButton
                  render={<a href={item.href} />}
                  aria-current={item.id === activeId ? 'page' : undefined}
                  tooltip={item.title}
                >
                  <Icon aria-hidden="true" />
                  <span>{item.title}</span>
                </SidebarMenuButton>
              </SidebarMenuItem>
            )
          })}
        </SidebarMenu>
      </SidebarGroup>
    </nav>
  )
}
