import { defineConfigs, defaults, field, validateValues, type ConfigValues } from '@9z/configs-shared/definition'
import { z } from 'zod'

const basic = '基本信息'
const search = '搜索与分享'
const copyright = '版权与备案'
const contact = '联系方式'
const footer = '页脚'
const fields = {
  name: field.text({ label: '网站名称', group: basic, default: '个人网站', required: true }),
  title: field.text({ label: '首页标题', group: basic, default: '', hint: '留空时使用网站名称。' }),
  url: field.text({ label: '网站正式地址', group: basic, default: '', format: 'url' }),
  establishedAt: field.text({ label: '建站日期', group: basic, default: '', format: 'date' }),
  slogan: field.text({ label: '网站标语', group: basic, default: '', full: true }),
  description: field.text({ label: '网站描述', group: basic, default: '', format: 'textarea', full: true }),
  keywords: field.tags({ label: '关键词', group: search, default: [], full: true }),
  shareTitle: field.text({ label: '分享标题', group: search, default: '' }),
  titleSeparator: field.choice({
    label: '标题分隔符',
    group: search,
    default: '·',
    options: ['·', '-', '|', '/', '—'],
  }),
  shareDescription: field.text({ label: '分享摘要', group: search, default: '', format: 'textarea', full: true }),
  copyrightOwner: field.text({ label: '版权所有者', group: copyright, default: '' }),
  copyrightStartYear: field.text({ label: '版权起始年份', group: copyright, default: '', format: 'year' }),
  copyrightUrl: field.text({ label: '版权所有者链接', group: copyright, default: '', format: 'url' }),
  copyrightNotice: field.text({ label: '版权声明', group: copyright, default: '' }),
  licenseName: field.text({ label: '许可协议名称', group: copyright, default: '' }),
  licenseUrl: field.text({ label: '许可协议地址', group: copyright, default: '', format: 'url' }),
  icpNumber: field.text({ label: 'ICP 备案号', group: copyright, default: '' }),
  icpUrl: field.text({
    label: 'ICP 备案查询地址',
    group: copyright,
    default: 'https://beian.miit.gov.cn/',
    format: 'url',
  }),
  publicSecurityNumber: field.text({ label: '公安联网备案号', group: copyright, default: '' }),
  publicSecurityUrl: field.text({ label: '公安备案查询地址', group: copyright, default: '', format: 'url' }),
  contactEmail: field.text({ label: '公开联系邮箱', group: contact, default: '', format: 'email', full: true }),
  socialLinks: field.links({ label: '社交平台', group: contact, default: [], full: true }),
  footer: field.text({ label: '页脚文案', group: footer, default: '', format: 'textarea', full: true }),
  privacyUrl: field.text({ label: '隐私政策地址', group: footer, default: '', format: 'link' }),
  termsUrl: field.text({ label: '使用条款地址', group: footer, default: '', format: 'link' }),
  footerLinks: field.links({ label: '附加链接', group: footer, default: [], full: true }),
}
export const site = defineConfigs({
  namespace: 'home',
  key: 'site',
  definitionRevision: 2,
  publisher: '站点',
  title: '网站信息',
  description: '名称、搜索与分享、版权与备案',
  fields,
  shared: Object.keys(fields) as (keyof typeof fields)[],
})
export type SiteInfo = ConfigValues<typeof site>
export const siteDefaults = defaults(site)
export type SiteBrand = Pick<SiteInfo, 'name' | 'titleSeparator'>
export function pageTitle(brand: SiteBrand, ...parts: string[]) {
  return [...parts, brand.name].join(` ${brand.titleSeparator} `)
}

export type Introduction = Pick<SiteInfo, 'slogan' | 'description' | 'contactEmail' | 'socialLinks'>
export function introduction({
  slogan,
  description,
  contactEmail,
  socialLinks,
}: Introduction): Introduction | undefined {
  if (slogan.trim() || description.trim() || contactEmail || socialLinks.length)
    return { slogan: slogan.trim(), description: description.trim(), contactEmail, socialLinks }
}
export const siteInfoSchema = z.custom<SiteInfo>(value => {
  try {
    validateValues(site, value)
    return true
  } catch {
    return false
  }
})

const notification = z.strictObject({ values: siteInfoSchema, revision: z.int().positive() })
const channelName = `${site.namespace}.${site.key}`
export function notifySiteSaved(values: SiteInfo, revision: number) {
  if (typeof BroadcastChannel === 'undefined') return
  const channel = new BroadcastChannel(channelName)
  channel.postMessage({ values, revision })
  channel.close()
}
export function onSiteSaved(update: (site: SiteInfo) => void) {
  if (typeof BroadcastChannel === 'undefined') return
  const channel = new BroadcastChannel(channelName)
  let latest = 0
  channel.onmessage = event => {
    const result = notification.safeParse(event.data)
    if (!result.success || result.data.revision <= latest) return
    latest = result.data.revision
    update(result.data.values)
  }
  return () => channel.close()
}
