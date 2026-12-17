import { defineConfigs, field, type ConfigValues } from '@9z/configs-shared'
import { media } from './routes.js'
const limit = (group: string, count: number) =>
  field.integer({
    label: '展示数量',
    group,
    default: count,
    options: Array.from({ length: 12 }, (_, i) => i + 1),
  })
const order = (group: string) =>
  field.choice({
    label: '排序方式',
    group,
    default: '最近推荐',
    options: ['最近推荐', '最新上传'],
  })
export const galleries = {
  image: { id: 'featured-images', title: '精选图片' },
  video: { id: 'featured-videos', title: '精选视频' },
}
export const homeSettings = defineConfigs({
  namespace: media,
  publisher: '媒体',
  key: 'home',
  definitionRevision: 1,
  title: '首页精选',
  description: '精选图片和视频的展示数量与排序',
  shared: ['imageLimit', 'imageOrder', 'videoLimit', 'videoOrder'],
  fields: {
    imageLimit: limit(galleries.image.title, 6),
    imageOrder: order(galleries.image.title),
    videoLimit: limit(galleries.video.title, 3),
    videoOrder: order(galleries.video.title),
  },
})
export function galleryOptions(config: ConfigValues<typeof homeSettings>, kind: keyof typeof galleries) {
  return { limit: config[`${kind}Limit`], byUpload: config[`${kind}Order`] === '最新上传' }
}
