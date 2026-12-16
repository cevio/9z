import type { resolveHome } from '@9z/home-shared'
import type { Context } from '@deepseek-ai/cordis'
import type { z } from 'zod'
import type { CommentSnapshot } from '../models/interactions.js'
import type { archiveFilter } from './inputs.js'
import type { blogHome } from './routes.js'

type Result<Operation extends (...args: never[]) => unknown> = Awaited<ReturnType<Operation>>
type Models = Context['models']
type Public = Models['blogPublic']
type Read = { [K in keyof Public]: Result<Public[K]> }
type List = Read['listPosts'] & {
  kind: 'list'
  title: string
  page: number
  limit: number
  categories: Read['listCategories']
}
export type Home = List & {
  section: typeof blogHome
  term: null
  tags: Read['listTags']
  months: Archives['months']
}
export type Archives = Read['archive'] & {
  kind: 'archives'
  title: string
  selection: z.output<typeof archiveFilter>
  page: number
  limit: number
}
export type Friends = { kind: 'friends'; title: string; items: Read['listFriends'] }
export type CommentView = Omit<CommentSnapshot, 'userId'> & {
  user: { id: string; displayName: string | null; avatar: string | null; homepage: string | null; bio: string | null }
}
type Article = NonNullable<Read['openPost']>
type Main =
  | Home
  | Archives
  | Friends
  | { kind: 'pages'; title: string; item: NonNullable<Read['readPage']> }
  | (List & { section: 'categories' | 'tags'; term: NonNullable<Read['readCategory'] | Read['readTag']> })
  | {
      kind: 'posts'
      title: string
      post: Article['post']
      engagement: Article['engagement'] | null
      categories: Read['listCategories']
      connections: NonNullable<Read['connections']>
      comments: Omit<Read['listComments'], 'items'> & { items: CommentView[] }
    }

type Site = Result<typeof resolveHome>
export interface LinesData {
  main: Main
  title: string
  site: { name: string; footer: Site['footer']; links: Site['links'] }
  path: string
  access: 'user' | 'unavailable' | 'guest'
  navigation: Read['listPages']
  sidebar: Read['listPages']
  latest: Read['latestPosts']
  recent: { comment: CommentView; post: Read['recentComments'][number]['post'] }[]
}
export type LinesInput = LinesData | { error: number; title: string }

type ManagementModels = {
  pages: Models['blogPages']
  comments: Models['blogComments']
  categories: Models['blogCategories']
  'friend-links': Models['blogFriends']
  posts: Models['blogPosts']
}
type Option = { id: string; name: string }
type PostOptions = {
  choices: Option[]
  labels: Option[]
  months: Result<Models['blogPosts']['archiveList']>['months']
}
export type ManagementData = {
  [K in keyof ManagementModels]: { resource: K; item: Result<ManagementModels[K]['read']> | null } & Result<
    ManagementModels[K]['list']
  > &
    (K extends 'posts' ? PostOptions : unknown)
}[keyof ManagementModels]
export type ManagementProblem = { error: string; recovery: string }
