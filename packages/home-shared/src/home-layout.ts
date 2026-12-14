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

export const homeBlockSchema = z.discriminatedUnion('kind', [
  ...homeContentSchema.options,
  z.strictObject({ kind: z.literal('rsc'), namespace: z.string().min(1), id: z.string().min(1) }),
])

export type HomeBlock = z.infer<typeof homeBlockSchema>
export type HomeContribution = { namespace: string; id: string; title: string }
export type HomeContent = z.infer<typeof homeContentSchema>

export function contributionKey({ namespace, id }: Pick<HomeContribution, 'namespace' | 'id'>) {
  return JSON.stringify([namespace, id])
}

export const homeLayoutSchema = z.strictObject({
  revision: z.int().nonnegative(),
  title: text,
  footer: z.string(),
  blocks: z.array(homeBlockSchema).refine(blocks => {
    const refs = blocks.filter(block => block.kind === 'rsc').map(contributionKey)
    return refs.length === new Set(refs).size
  }, '同一个服务区块只能添加一次。'),
})

export type HomeLayout = z.infer<typeof homeLayoutSchema>
export const savedHomeSchema = z.strictObject({ revision: z.int().positive() })
export const homeSaveResultSchema = z.union([
  savedHomeSchema,
  z.strictObject({ error: z.enum(['conflict', 'unavailable']) }),
])
export type HomeSaveResult = z.infer<typeof homeSaveResultSchema>
