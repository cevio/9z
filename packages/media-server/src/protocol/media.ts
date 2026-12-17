export const extensions = {
  'image/png': 'png',
  'image/gif': 'gif',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
  'image/avif': 'avif',
  'video/mp4': 'mp4',
  'video/quicktime': 'mov',
}
export type Format = keyof typeof extensions
export const maxFileSize = 2 ** 40
export const maxFilenameLength = 255
export const validFilename = (name: string) =>
  name.length > 0 && name.length <= maxFilenameLength && !/[\\/\p{Cc}\p{Cs}]/u.test(name)
export const maxChunkSize = 16 * 1024 * 1024
export const chunkSize = 8 * 1024 * 1024
export const expiry = 600000
export const video = (type: string) => type.startsWith('video/')
export const states = {
  'not-applicable': '图片',
  pending: '排队中',
  processing: '转换中',
  cancelling: '正在取消',
  cancelled: '已取消',
  failed: '转换失败',
  ready: '可播放',
}
export type Playback = keyof typeof states
export function canRecommend(shareId: string | null, playback: Playback) {
  return !!shareId && (playback === 'ready' || playback === 'not-applicable')
}
export const uploadStates = {
  'ready-upload': '已完成',
  uploading: '上传中',
  'failed-upload': '上传失败',
  deleted: '已删除',
}
export const adminLimit = 10

export const maxTags = 20
export const maxTagInput = 128
export const maxTagLength = 32
export const normalizeTag = (name: string) => name.normalize('NFKC').trim().replace(/\s+/gu, ' ')
export function normalizedNames(values: string[]) {
  const unique = new Map<string, string>()
  for (const raw of values) {
    const name = normalizeTag(raw)
    if (!name || [...name].length > maxTagLength || /[\p{Cc}\p{Cs}]/u.test(name)) return
    const key = name.toLowerCase()
    if (!unique.has(key)) unique.set(key, name)
  }
  return unique
}
