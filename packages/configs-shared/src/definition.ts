import { gatewayNamespacePattern } from '@9z/gateway-shared/paths'
import { z } from 'zod'

export const configsService = 'configs'
export const settingsPath = 'settings'
const key = z
  .string()
  .regex(/^[a-zA-Z][a-zA-Z0-9_-]*$/u)
  .max(80)
  .refine(k => !Object.hasOwn(Object.prototype, k))
const text = z.string().min(1).max(200)
const common = {
  label: text,
  group: text.optional(),
  hint: z.string().max(400).optional(),
  full: z.boolean().optional(),
}
const links = z.array(z.strictObject({ title: text, url: z.string() })).max(50)
const tags = z.array(text).max(50)
const schema = z.discriminatedUnion('kind', [
  z.strictObject({
    ...common,
    kind: z.literal('text'),
    default: z.string(),
    required: z.boolean().optional(),
    format: z.enum(['url', 'link', 'email', 'date', 'year', 'textarea']).optional(),
  }),
  z.strictObject({ ...common, kind: z.literal('boolean'), default: z.boolean() }),
  z.strictObject({ ...common, kind: z.literal('choice'), default: text, options: z.array(text).min(1) }),
  z.strictObject({ ...common, kind: z.literal('integer'), default: z.int(), options: z.array(z.int()).min(1) }),
  z.strictObject({ ...common, kind: z.literal('tags'), default: tags }),
  z.strictObject({ ...common, kind: z.literal('links'), default: links }),
])
export type ConfigField = z.infer<typeof schema>
type Kind = ConfigField['kind']
function factory<K extends Kind>(kind: K) {
  return (params: Omit<Extract<ConfigField, { kind: K }>, 'kind'>) =>
    ({ ...params, kind }) as Extract<ConfigField, { kind: K }>
}
export const field = {
  text: factory('text'),
  boolean: factory('boolean'),
  integer: factory('integer'),
  choice: factory('choice'),
  tags: factory('tags'),
  links: factory('links'),
}
export type ConfigValue = ConfigField['default']
export type ConfigData = Record<string, ConfigValue>
export const referenceSchema = z.strictObject({
  namespace: z.string().regex(gatewayNamespacePattern),
  key,
})
const definition = referenceSchema.extend({
  definitionRevision: z.int().positive(),
  publisher: text,
  title: text,
  description: z.string().max(400),
  fields: z.record(key, schema),
  shared: z.array(key).min(1),
})
export type ConfigDefinition = z.infer<typeof definition>
export type ConfigValues<D extends ConfigDefinition> = { [K in keyof D['fields']]: D['fields'][K]['default'] }
export function configId(ref: z.infer<typeof referenceSchema>) {
  return `${ref.namespace}.${ref.key}`
}
function address(value: string, relative: boolean) {
  if (/[\s\\]/u.test(value)) return false
  if (relative && value.startsWith('/')) return !value.startsWith('//')
  const url = URL.parse(value)
  return !!url && ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password
}
export function fieldError(f: ConfigField, v: unknown): string | undefined {
  switch (f.kind) {
    case 'text':
      if (typeof v !== 'string' || v.length > 4096 || v.includes('\0')) return '请输入有效文本，最多 4096 个字符。'
      if (f.required && !v.trim()) return `请填写${f.label}。`
      if (!v) return
      if ((f.format === 'url' || f.format === 'link') && !address(v, f.format === 'link')) return '请检查链接地址。'
      if (f.format === 'email' && !z.email().safeParse(v).success) return '请检查邮箱地址。'
      if (f.format === 'date' && !z.iso.date().safeParse(v).success) return '请填写有效日期。'
      if (f.format === 'year' && (!/^\d{4}$/u.test(v) || Number(v) > new Date().getFullYear()))
        return '请检查起始年份。'
      return
    case 'boolean':
      return typeof v === 'boolean' ? undefined : '请选择开关状态。'
    case 'choice':
      return typeof v === 'string' && f.options.includes(v) ? undefined : '请选择有效选项。'
    case 'integer':
      return typeof v === 'number' && f.options.includes(v) ? undefined : '请选择有效数值。'
    case 'links': {
      const result = links.safeParse(v)
      if (!result.success || result.data.some(l => !l.title.trim() || !address(l.url, true)))
        return '请填写名称和有效地址。'
      return
    }
    case 'tags': {
      const result = tags.safeParse(v)
      if (!result.success || result.data.some(v => !v.trim()) || new Set(result.data).size !== result.data.length)
        return '请检查关键词。'
      return
    }
  }
}
export function validateValues<D extends ConfigDefinition>(def: D, input: unknown): ConfigValues<D> {
  if (
    !input ||
    typeof input !== 'object' ||
    Array.isArray(input) ||
    Object.keys(input).length !== Object.keys(def.fields).length
  )
    throw new TypeError('配置字段不匹配。')
  for (const [key, field] of Object.entries(def.fields)) {
    const message = fieldError(field, (input as ConfigData)[key])
    if (message) throw new TypeError(message)
  }
  return input as ConfigValues<D>
}
export function defaults<D extends ConfigDefinition>(def: D) {
  return Object.fromEntries(Object.entries(def.fields).map(([k, f]) => [k, f.default])) as ConfigValues<D>
}
export const definitionSchema = definition.refine(
  def =>
    new Set(def.shared).size === def.shared.length &&
    def.shared.every(k => Object.hasOwn(def.fields, k)) &&
    Object.values(def.fields).every(f => !fieldError(f, f.default)),
  'Invalid default values or shared fields',
)
export function defineConfigs<F extends Record<string, ConfigField>, K extends keyof F & string>(
  def: Omit<ConfigDefinition, 'fields' | 'shared'> & { fields: F; shared: K[] },
) {
  definitionSchema.parse(def)
  return def
}
export const writeSchema = referenceSchema.extend({
  definitionRevision: z.int().positive(),
  revision: z.int().nonnegative(),
  values: z.record(key, z.unknown()),
})
export type ConfigRecord = { definition: ConfigDefinition; revision: number; values: ConfigData }
