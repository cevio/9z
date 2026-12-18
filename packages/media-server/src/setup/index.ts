import { editScalar, field, previewRow, setupYaml, type SetupMode } from '@9z/setup-shared'
import { media } from '../protocol/routes.js'
import { storageRootSchema } from '../services/storage-config.js'

export function setup(mode: SetupMode) {
  return setupYaml(
    media,
    async doc => {
      const current = doc.get('storageRoot')
      const root = await field(
        '媒体存储目录',
        current,
        value => storageRootSchema.safeParse(value).success || '请输入绝对路径',
      )
      const rows = [editScalar(doc, ['storageRoot'], root, '媒体存储目录')]
      if (current && current !== root)
        rows.push(previewRow('目录绑定', undefined, '仅修改配置，不迁移文件。与已绑定目录不符时，服务将无法启动。'))
      return rows
    },
    mode,
  )
}
