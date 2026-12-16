import { EntitySchema } from 'typeorm'
import { passkeyNameLimit } from '../protocol/passkeys.js'
import { userEntity } from './user.js'

export interface UserPasskey {
  id: string
  user_id: string
  name: string
  rp_id: string
  credential_id: string
  public_key: Buffer
  sign_count: number
  aaguid: string | null
  transports: string[] | null
  backup_eligible: boolean
  backed_up: boolean
  last_used_at: Date | null
  created_at: Date
  updated_at: Date
}

export const userPasskeyEntity = new EntitySchema<UserPasskey>({
  name: 'UserPasskey',
  tableName: 'user_passkeys',
  columns: {
    id: { type: 'uuid', primary: true },
    user_id: { type: 'uuid' },
    name: { type: 'varchar', length: passkeyNameLimit },
    rp_id: { type: 'varchar', length: 253 },
    credential_id: { type: 'text' },
    public_key: { type: 'bytea' },
    sign_count: { type: 'bigint', transformer: { to: String, from: Number } },
    aaguid: { type: 'uuid', nullable: true },
    transports: { type: 'text', array: true, nullable: true },
    backup_eligible: { type: 'boolean' },
    backed_up: { type: 'boolean' },
    last_used_at: { type: 'timestamptz', nullable: true },
    created_at: { type: 'timestamptz', createDate: true },
    updated_at: { type: 'timestamptz', updateDate: true },
  },
  foreignKeys: [{ target: userEntity, columnNames: ['user_id'], referencedColumnNames: ['id'], onDelete: 'CASCADE' }],
  uniques: [{ name: 'user_passkeys_credential_unique', columns: ['rp_id', 'credential_id'] }],
  indices: [{ name: 'idx_user_passkeys_user_rp', columns: ['user_id', 'rp_id'] }],
})
