import { defineConfigs, field } from '@9z/configs-shared'
import { resource } from './routes.js'

const inherit = '沿用大组设置'
export const homeSettings = defineConfigs({
  namespace: resource,
  publisher: '资源',
  key: 'home',
  definitionRevision: 1,
  title: '首页展示',
  description: '每类资源的展示数量与排序',
  shared: ['limit', 'order'],
  fields: {
    limit: field.choice({
      label: '每个分类展示数量',
      default: inherit,
      options: [inherit, ...Array.from({ length: 12 }, (_, i) => String(i + 1))],
    }),
    order: field.choice({ label: '分类内资源排序', default: '目录排序', options: ['目录排序', '最新添加'] }),
  },
})
export function homeLimit(value: string, previewLimit: number) {
  return value === inherit ? previewLimit : Number(value)
}
