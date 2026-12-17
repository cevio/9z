import { z } from 'zod'

const text = z.string().refine(value => value.trim().length > 0, '请输入内容。')
const address = z.string().refine(value => {
  if (/[\s\\]/u.test(value)) return false
  if (value.startsWith('/')) return !value.startsWith('//')
  const url = URL.parse(value)
  return url?.protocol === 'https:' || url?.protocol === 'http:'
}, '请输入以 / 开头的站内路径或 HTTP(S) 地址。')

export const homeContentSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('heading'), text }),
  z.strictObject({ kind: z.literal('paragraph'), text }),
  z.strictObject({ kind: z.literal('image'), src: address, alt: z.string() }),
  z.strictObject({ kind: z.literal('link'), href: address, text }),
])

export const homeLocalBlockSchema = z.discriminatedUnion('kind', [
  ...homeContentSchema.options,
  z.strictObject({ kind: z.literal('site-intro') }),
  z.strictObject({
    kind: z.literal('columns'),
    columns: z
      .array(
        z.strictObject({
          width: z.number().positive(),
          blocks: z.array(homeContentSchema),
        }),
      )
      .min(2)
      .max(4)
      .refine(
        columns => Math.abs(columns.reduce((total, column) => total + column.width, 0) - 100) < 0.001,
        '各栏宽度之和须为 100%。',
      ),
  }),
])

export type HomeLocalBlock = z.infer<typeof homeLocalBlockSchema>

export const homeBlockSchema = z.discriminatedUnion('kind', [
  ...homeLocalBlockSchema.options,
  z.strictObject({ kind: z.literal('rsc'), namespace: z.string().min(1), id: z.string().min(1) }),
])

export type HomeBlock = z.infer<typeof homeBlockSchema>
const previewLink = z.strictObject({ title: text, href: address })
const list = z.strictObject({
  kind: z.literal('list'),
  more: previewLink,
  empty: text,
  items: z.array(previewLink.extend({ publishedAt: z.iso.datetime(), summary: text.optional() })),
})
export type HomeListPreview = z.infer<typeof list>
const gallery = z.strictObject({
  kind: z.literal('gallery'),
  format: z.enum(['image', 'video']),
  items: z.array(z.strictObject({ src: address })),
})
const card = previewLink.extend({
  id: text,
  cover: address.optional(),
  badge: text.optional(),
  description: text.optional(),
})
const groups = z.strictObject({
  kind: z.literal('groups'),
  more: previewLink,
  items: z.array(previewLink.extend({ items: z.array(card) })),
})
export const homePreviewSchema = z.discriminatedUnion('kind', [list, gallery, groups])
export type HomePreview = z.infer<typeof homePreviewSchema>
export type HomeBlockContent = { title: string; data: HomePreview }
export type HomeContribution = { namespace: string; id: string; title: string; preview?: HomePreview }
export type HomeContent = z.infer<typeof homeContentSchema>

export function homeSections<T extends Pick<HomeBlock, 'kind'>>(blocks: readonly T[]): T[][] {
  const sections: T[][] = []
  let current: T[] | undefined
  for (const block of blocks) {
    if (block.kind === 'columns' || block.kind === 'rsc' || block.kind === 'site-intro') {
      sections.push([block])
      current = undefined
    } else {
      if (!current || block.kind === 'heading') {
        current = []
        sections.push(current)
      }
      current.push(block)
    }
  }
  return sections
}

export function contributionKey({ namespace, id }: Pick<HomeContribution, 'namespace' | 'id'>) {
  return JSON.stringify([namespace, id])
}

export const homeLayoutSchema = z.strictObject({
  revision: z.int().nonnegative(),
  blocks: z
    .array(homeBlockSchema)
    .refine(blocks => {
      const refs = blocks.filter(block => block.kind === 'rsc').map(contributionKey)
      return refs.length === new Set(refs).size
    }, '同一个服务区块只能添加一次。')
    .refine(blocks => blocks.filter(block => block.kind === 'site-intro').length <= 1, '站点介绍只能添加一次。'),
})

export type HomeLayout = z.infer<typeof homeLayoutSchema>
export const savedHomeSchema = z.strictObject({ revision: z.int().positive() })
export const homeSaveResultSchema = z.union([
  savedHomeSchema,
  z.strictObject({ error: z.enum(['conflict', 'unavailable']) }),
])
export type HomeSaveResult = z.infer<typeof homeSaveResultSchema>
