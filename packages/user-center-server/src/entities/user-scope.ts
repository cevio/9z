import { EntitySchema } from 'typeorm'
import { userEntity } from './user.js'

export const userScopeEntity = new EntitySchema<{ user_id: string; scope: string }>({
  name: 'UserScope',
  tableName: 'user_scopes',
  columns: { user_id: { type: 'uuid', primary: true }, scope: { type: 'text', primary: true } },
  foreignKeys: [{ target: userEntity, columnNames: ['user_id'], referencedColumnNames: ['id'], onDelete: 'CASCADE' }],
})
