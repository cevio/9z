import type { ConfigValues } from '@9z/configs-shared'
import type { reading, friendLinks } from './configs.js'
import type { HomeAccount, resolveHome } from '@9z/home-shared'
import type { Context } from '@deepseek-ai/cordis'
import type { z } from 'zod'
import type { CommentSnapshot } from '../models/interactions.js'
import type { archiveFilter } from './inputs.js'
import { type blogHome, blogPath, postPath } from './routes.js'
import type { HomeListPreview } from '@9z/home-shared/home-layout'

type Result<Operation extends (...args: never[]) => unknown> = Awaited<ReturnType<Operation>>
type Models = Context['models']
export type PostOptionsPage = Result<Models['blogPosts']['options']>
type Public = Models['blogPublic']
type Read = { [K in keyof Public]: Result<Public[K]> }
export function latestPostsList(posts: Read['latestPosts']): HomeListPreview {
  return {
    kind: 'list',
    more: { title: '全部日志', href: blogPath() },
    empty: '暂无日志。',
    items: posts.map(post => ({
      title: post.title,
      href: postPath(post),
      summary: post.summary ?? undefined,
      publishedAt: post.publishedAt.toISOString(),
    })),
  }
}
type List = Read['listPosts'] & {
  kind: 'list'
  title: string
  page: number
  limit: number
}
export type Home = List & {
  section: typeof blogHome
  term: null
}
export type Archives = Read['archive'] & {
  kind: 'archives'
  title: string
  selection: z.output<typeof archiveFilter>
  page: number
  limit: number
}
export type Friends = {
  kind: 'friends'
  title: string
  items: Read['listFriends']
  settings: ConfigValues<typeof friendLinks>
}
export type CommentView = Omit<CommentSnapshot, 'userId'> & {
  user: { id: string; displayName: string | null; avatar: string | null; homepage: string | null; bio: string | null }
}
export function commentAuthorName(user: CommentView['user']) {
  return user.displayName || '读者'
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
      connections: NonNullable<Read['connections']>
      comments: Omit<Read['listComments'], 'items'> & { items: CommentView[] }
    }

type Site = Result<typeof resolveHome>
export interface LinesData {
  main: Main
  title: string
  site: Site['site'] & { links: Site['links'] }
  preferences: ConfigValues<typeof reading>
  path: string
  access: 'user' | 'unavailable' | 'guest'
  account: HomeAccount
  categories: Read['listCategories']
  tags: Read['listTags']
  months: Archives['months']
  navigation: Read['listPages']
  sidebar: Read['listPages']
  latest: Read['latestPosts']
  recent: { comment: CommentView; post: Read['recentComments'][number]['post'] }[]
}
export type LinesInput = LinesData | { error: number; title: string }

type ManagementModels = {
  pages: Models['blogPages']
  categories: Models['blogCategories']
  'friend-links': Models['blogFriends']
  posts: Models['blogPosts']
}
export type ManagedComment = Omit<Result<Models['blogComments']['read']>, 'userId' | 'post'> & {
  author: { name: string; avatar: string | null }
  post: { title: string; href: string }
}
type ManagedComments = Omit<Result<Models['blogComments']['list']>, 'items'> & {
  resource: 'comments'
  items: ManagedComment[]
  item: ManagedComment | null
}
type Option = { id: string; name: string }
type PostOptions = {
  choices: Option[]
  labels: Option[]
  months: Result<Models['blogPosts']['archiveList']>['months']
}
export type ManagementData =
  | {
      [K in keyof ManagementModels]: { resource: K; item: Result<ManagementModels[K]['read']> | null } & Result<
        K extends 'posts' ? Models['blogPosts']['listPage'] : ManagementModels[K]['list']
      > &
        (K extends 'posts' ? PostOptions : unknown)
    }[keyof ManagementModels]
  | ManagedComments
export type ManagementProblem = { error: string; recovery: string }
