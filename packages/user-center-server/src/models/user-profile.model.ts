import { userLookupSchema } from '@9z/user-center-shared/users'
import { defineModel, defineModelOperation, type InferModel } from '@ainess/model'
import { userEntity } from '../entities/user.js'
import type {} from '../services/user-profile-cache.service.js'

const model = defineModel('userProfile', {
  getProfile: defineModelOperation({
    schema: userLookupSchema,
    inject: ['userProfileCache'],
    async execute({ userId }, { signal }, { userProfileCache }) {
      signal?.throwIfAborted()
      return (await userProfileCache.read(userId)) ?? null
    },
  }),
  isAdmin: defineModelOperation({
    schema: userLookupSchema,
    inject: ['typeorm'],
    execute({ userId }, { signal }, { typeorm }) {
      signal?.throwIfAborted()
      return typeorm.getRepository(userEntity).existsBy({ id: userId, is_admin: true })
    },
  }),
})

declare module '@ainess/model' {
  interface ModelTypes {
    userProfile: InferModel<typeof model>
  }
}

export default model
