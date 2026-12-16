import { defineConfigs, field } from '@9z/configs-shared'
import { blog, blogTitle } from './routes.js'
const source = { namespace: blog, publisher: blogTitle, definitionRevision: 1 }
export const reading = defineConfigs({
  ...source,
  key: 'reading',
  title: '文章与评论',
  description: '文章分页、相关阅读与评论审核',
  shared: ['pageSize', 'recentCount', 'showRelated', 'comments', 'review'],
  fields: {
    pageSize: field.choice({
      label: '每页文章数',
      group: '阅读',
      full: true,
      default: '按页面默认',
      options: ['按页面默认', '6', '9', '10', '12', '18'],
    }),
    recentCount: field.integer({
      label: '近期评论数量',
      group: '阅读',
      full: true,
      default: 5,
      options: [3, 5, 8, 10],
    }),
    showRelated: field.boolean({ label: '显示相关文章', group: '阅读', full: true, default: true }),
    comments: field.boolean({ label: '允许提交评论', group: '评论', full: true, default: true }),
    review: field.choice({
      label: '评论审核',
      group: '评论',
      full: true,
      default: '全部需审核',
      options: ['全部需审核', '首次评论需审核', '直接显示'],
    }),
  },
})
export function articlePageSize(pageSize: string, page: 'home' | 'categories' | 'tags') {
  return pageSize === reading.fields.pageSize.default ? (page === 'home' ? 10 : 9) : Number(pageSize)
}

export const friendLinks = defineConfigs({
  ...source,
  key: 'friendLinks',
  title: '友链',
  description: '排序、分组和站点图标',
  shared: ['order', 'sections', 'icon'],
  fields: {
    order: field.choice({
      label: '友链排序',
      group: '链接展示',
      full: true,
      default: '手动排序',
      options: ['手动排序', '网站名称', '最近添加'],
    }),
    sections: field.boolean({ label: '按名称首字符分组', group: '链接展示', full: true, default: false }),
    icon: field.boolean({ label: '显示站点图标', group: '链接展示', full: true, default: true }),
  },
})
