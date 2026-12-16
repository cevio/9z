import { defaultAdminPageSize } from '@9z/admin-shared/pagination'
import { defineConfigs, field } from '@9z/configs-shared'
import { userCenter } from '@9z/user-center-shared'
export const users = defineConfigs({
  namespace: userCenter,
  key: 'users',
  publisher: '用户中心',
  title: '用户列表',
  description: '列表分页与默认排序',
  definitionRevision: 1,
  shared: ['pageSize', 'order'],
  fields: {
    pageSize: field.integer({
      label: '每页用户数',
      full: true,
      default: defaultAdminPageSize,
      options: [12, 20, 32, 48],
    }),
    order: field.choice({
      label: '默认排序',
      full: true,
      default: '最近注册',
      options: ['最近注册', '最早注册', '昵称升序'],
    }),
  },
})
