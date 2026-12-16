import { EntitySchema } from 'typeorm'

export interface User {
  id: string
  email: string
  password_hash: string
  scope_version: number
  is_admin: boolean
  forbidden: boolean
  nick_name: string | null
  avatar_url: string | null
  bio: string | null
  website_url: string | null
  created_at: Date
  updated_at: Date
}

export const userEntity = new EntitySchema<User>({
  name: 'User',
  tableName: 'users',
  columns: {
    id: { type: 'uuid', primary: true },
    email: { type: 'varchar', length: 254 },
    password_hash: { type: 'text' },
    scope_version: { type: 'integer', default: 0 },
    is_admin: { type: 'boolean', default: false },
    forbidden: { type: 'boolean', default: false },
    nick_name: { type: 'varchar', length: 80, nullable: true },
    avatar_url: { type: 'varchar', length: 2048, nullable: true },
    bio: { type: 'varchar', length: 500, nullable: true },
    website_url: { type: 'varchar', length: 2048, nullable: true },
    created_at: { type: 'timestamptz', createDate: true },
    updated_at: { type: 'timestamptz', updateDate: true },
  },
  uniques: [{ name: 'users_email_unique', columns: ['email'] }],
  checks: [{ name: 'users_email_lowercase', expression: '"email" = lower("email")' }],
})
