import type { ControlShellProps } from '@9z/admin-server/layout'
import type { homeMemberAccount, HomePageData } from '@9z/home-shared'
import type { Context } from '@deepseek-ai/cordis'
import type { accessPage, uploadsPage } from '../http/management.js'
import type { Section } from './routes.js'
type Model = Context['models']['mediaLibrary']
export type Member = ReturnType<typeof homeMemberAccount>
export type MediaPage = Awaited<ReturnType<Model['list']>>
export type MediaDetails = Awaited<ReturnType<Model['read']>>
export type MediaFile = MediaPage['items'][number]
export type TagInfo = MediaFile['tags'][number] & { covers?: Awaited<ReturnType<Model['directory']>>[number]['covers'] }
export type MediaAccess = Awaited<ReturnType<Model['access']>>
export type Task = Awaited<ReturnType<Model['readUpload']>>
export type Visibility = NonNullable<Parameters<Model['list']>[0]['visibility']>
export type PrivatePage = {
  section: Section
  tagId?: string
  access: MediaAccess
  adminHref?: string
  account: Member
  siteName: string
  list: MediaPage
  tags: TagInfo[]
  uploads: Task[]
}
export type ErrorPage = { error: number; account?: Member; siteName: string; admin?: boolean }
export type FrontInput = (PrivatePage | ErrorPage) & Pick<HomePageData, 'links'>
export type Accounts = Awaited<ReturnType<typeof accessPage>>
export type Uploads = Awaited<ReturnType<typeof uploadsPage>>
export type BackInput = { shell: ControlShellProps; access: MediaAccess } & (
  | { menu: 'access'; initial: Accounts }
  | { menu: 'uploads'; initial: Uploads }
)
