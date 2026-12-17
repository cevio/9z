import { randomUUID } from 'node:crypto'
import { loginChallengeSchema } from '@9z/auth-center-shared'
import { defineModel, defineModelOperation, type InferModel } from '@ainess/model'
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
} from '@simplewebauthn/server'
import { findAuthenticatorById } from 'passkey-authenticator-aaguids'
import { QueryFailedError, type DataSource } from 'typeorm'
import { z } from 'zod'
import { authorizationClient } from '../clients/authorization-client.js'
import { userEntity } from '../entities/user.js'
import { userPasskeyEntity, type UserPasskey } from '../entities/user-passkey.js'
import { passkeyNameLimit, type PasskeySummary } from '../protocol/passkeys.js'
import { assertion, registration } from '../protocol/webauthn.js'
import { challenges, ceremonyTimeout, requireRecent, confirmRecent } from './passkey-challenges.js'
import { AccountError, DisabledAccountError, profileText } from './account.model.js'

const session = z.strictObject({ userId: z.uuid(), sessionId: z.string().min(1), authTime: z.int().positive() })
const site = z.strictObject({ rpId: z.string(), origin: z.string() })
const owner = site.extend({ session })
const noParams = z.strictObject({})
const id = z.uuid()

const authenticationContext = z.union([
  z.strictObject({ loginChallenge: loginChallengeSchema }),
  z.strictObject({ session }),
])
export const passkeySchemas = {
  list: owner,
  register: owner.extend({ input: z.union([noParams, registration]) }),
  rename: owner.extend({ input: z.strictObject({ id, name: profileText.min(1).max(passkeyNameLimit) }) }),
  remove: owner.extend({ input: z.strictObject({ id }) }),
  authenticate: site.extend({
    context: authenticationContext,
    input: z.union([noParams, assertion]),
  }),
  confirm: owner.extend({ verifiedUserId: z.uuid() }),
}
export type PasskeyOwner = z.infer<typeof owner>
export type PasskeySite = z.infer<typeof site>

function rejected() {
  return new AccountError(400, '通行密钥验证失败，请重试或使用其他登录方式。')
}

function scope({ session, rpId }: PasskeyOwner) {
  return { user_id: session.userId, rp_id: rpId }
}

async function descriptors(db: DataSource, owner: PasskeyOwner) {
  const keys = await db
    .getRepository(userPasskeyEntity)
    .find({ where: scope(owner), select: { credential_id: true, transports: true } })
  return keys.map(key => ({ id: key.credential_id, transports: key.transports ?? undefined }))
}

// The authenticator ID only suggests a label and never determines trust.
export function initialPasskeyName(id: string, aaguid: string | null) {
  const provider = aaguid && findAuthenticatorById({ authenticatorId: aaguid })
  return provider ? provider.name.slice(0, passkeyNameLimit) : `通行密钥 · ${id.slice(0, 6).toUpperCase()}`
}

function summary(key: UserPasskey): PasskeySummary {
  return {
    id: key.id,
    name: key.name,
    backupEligible: key.backup_eligible,
    securityKey: key.transports?.some(t => ['usb', 'nfc', 'ble'].includes(t)) ?? false,
    createdAt: key.created_at.toISOString(),
    lastUsedAt: key.last_used_at?.toISOString() ?? null,
  }
}

function missing() {
  return new AccountError(404, '这把通行密钥已不存在，请刷新后重试。')
}

const model = defineModel('userPasskeys', {
  list: defineModelOperation({
    schema: passkeySchemas.list,
    inject: ['typeorm'],
    async execute(owner, { signal }, { typeorm }) {
      signal?.throwIfAborted()
      const keys = await typeorm.getRepository(userPasskeyEntity).find({
        where: scope(owner),
        select: {
          id: true,
          name: true,
          transports: true,
          backup_eligible: true,
          created_at: true,
          last_used_at: true,
        },
        order: { created_at: 'DESC', id: 'ASC' },
      })
      return keys.map(summary)
    },
  }),
  register: defineModelOperation({
    schema: passkeySchemas.register,
    inject: ['typeorm', 'ioredis'],
    async execute(owner, { signal }, { typeorm, ioredis }) {
      await requireRecent(ioredis, owner)
      const { input, origin, session } = owner
      const { rp_id: rpID, user_id: userId } = scope(owner)
      const challenge = challenges(ioredis, origin, 'register', session.sessionId)
      signal?.throwIfAborted()
      if (!('response' in input)) {
        const user = await typeorm
          .getRepository(userEntity)
          .findOne({ where: { id: userId, forbidden: false }, select: { email: true, nick_name: true } })
        if (!user) throw new DisabledAccountError()
        const options = await generateRegistrationOptions({
          rpID,
          rpName: rpID,
          userID: Buffer.from(userId),
          userName: user.email,
          userDisplayName: user.nick_name || user.email,
          timeout: ceremonyTimeout,
          attestationType: 'none',
          authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
          excludeCredentials: await descriptors(typeorm, owner),
        })
        await challenge.issue(options)
        return { options }
      }
      if (!(await challenge.consume(input.challenge))) throw rejected()
      const verification = await verifyRegistrationResponse({
        response: input.response,
        expectedChallenge: input.challenge,
        expectedOrigin: origin,
        expectedRPID: rpID,
        requireUserVerification: true,
      }).catch(() => {
        throw rejected()
      })
      if (!verification.verified) throw rejected()
      const { credential, aaguid, credentialDeviceType, credentialBackedUp } = verification.registrationInfo
      if (credential.id !== input.response.id) throw rejected()
      const providerId = aaguid === '00000000-0000-0000-0000-000000000000' ? null : aaguid
      const id = randomUUID()
      const stored = typeorm.getRepository(userPasskeyEntity).create({
        ...scope(owner),
        id,
        name: initialPasskeyName(id, providerId),
        credential_id: credential.id,
        public_key: Buffer.from(credential.publicKey),
        sign_count: credential.counter,
        transports: credential.transports ?? null,
        aaguid: providerId,
        backup_eligible: credentialDeviceType === 'multiDevice',
        backed_up: credentialBackedUp,
        last_used_at: null,
      })
      signal?.throwIfAborted()
      try {
        await typeorm.getRepository(userPasskeyEntity).insert(stored)
      } catch (error) {
        if (
          error instanceof QueryFailedError &&
          'constraint' in error &&
          error.constraint === 'user_passkeys_credential_unique'
        ) {
          throw new AccountError(409, '这把通行密钥已添加，请选择其他保存位置。')
        }
        throw error
      }
      return { key: summary(stored) }
    },
  }),
  rename: defineModelOperation({
    schema: passkeySchemas.rename,
    inject: ['typeorm'],
    async execute(owner, { signal }, { typeorm }) {
      signal?.throwIfAborted()
      const { id, name } = owner.input
      const result = await typeorm.getRepository(userPasskeyEntity).update({ ...scope(owner), id }, { name })
      if (!result.affected) throw missing()
    },
  }),
  remove: defineModelOperation({
    schema: passkeySchemas.remove,
    inject: ['typeorm', 'ioredis'],
    async execute(owner, { signal }, { typeorm, ioredis }) {
      await requireRecent(ioredis, owner)
      signal?.throwIfAborted()
      const result = await typeorm.getRepository(userPasskeyEntity).delete({ ...scope(owner), id: owner.input.id })
      if (!result.affected) throw missing()
    },
  }),
  authenticate: defineModelOperation({
    schema: passkeySchemas.authenticate,
    inject: ['typeorm', 'ioredis', 'micro'],
    async execute({ context, origin, rpId, input }, { signal }, { typeorm, ioredis, micro }) {
      const actor = 'session' in context ? context.session : undefined
      const challenge =
        'session' in context
          ? challenges(ioredis, origin, 'verify', context.session.sessionId)
          : challenges(ioredis, origin, 'login', context.loginChallenge)
      signal?.throwIfAborted()
      if (!('response' in input)) {
        const allowCredentials = actor ? await descriptors(typeorm, { session: actor, origin, rpId }) : undefined
        if (allowCredentials?.length === 0) throw missing()
        const options = await generateAuthenticationOptions({
          rpID: rpId,
          timeout: ceremonyTimeout,
          userVerification: 'required',
          allowCredentials,
        })
        await challenge.issue(options)
        return { options }
      }
      if (!(await challenge.consume(input.challenge))) throw rejected()
      const { response } = input
      const authTime = Date.now()
      const identity = await typeorm.transaction(async tx => {
        const keys = tx.getRepository(userPasskeyEntity)
        const key = await keys.findOne({
          where: { rp_id: rpId, credential_id: response.id },
          lock: { mode: 'pessimistic_write' },
        })
        if (!key || (actor && actor.userId !== key.user_id)) throw rejected()
        const handle = response.response.userHandle
        if ((!actor || handle !== undefined) && handle !== Buffer.from(key.user_id).toString('base64url'))
          throw rejected()
        const verified = await verifyAuthenticationResponse({
          response,
          expectedChallenge: input.challenge,
          expectedOrigin: origin,
          expectedRPID: rpId,
          requireUserVerification: true,
          credential: { id: key.credential_id, publicKey: new Uint8Array(key.public_key), counter: key.sign_count },
        }).catch(() => {
          throw rejected()
        })
        if (!verified.verified) throw rejected()
        const { newCounter, credentialDeviceType, credentialBackedUp } = verified.authenticationInfo
        if (key.backup_eligible !== (credentialDeviceType === 'multiDevice')) throw rejected()
        signal?.throwIfAborted()
        const user = await tx.getRepository(userEntity).findOne({
          where: { id: key.user_id },
          select: { id: true, forbidden: true },
          lock: { mode: 'pessimistic_read' },
        })
        if (!user || user.forbidden) throw new DisabledAccountError()
        const credentialEpoch = await authorizationClient(micro, signal)('readEpoch', { userId: user.id })
        await keys.update(key.id, {
          sign_count: newCounter,
          backed_up: credentialBackedUp,
          ...(!actor && { last_used_at: new Date() }),
        })
        return { userId: user.id, authTime, credentialEpoch }
      })
      return { identity }
    },
  }),
  confirm: defineModelOperation({
    schema: passkeySchemas.confirm,
    inject: ['ioredis'],
    async execute(input, { signal }, { ioredis }) {
      if (input.session.userId !== input.verifiedUserId) throw rejected()
      signal?.throwIfAborted()
      await confirmRecent(ioredis, input)
    },
  }),
})
declare module '@ainess/model' {
  interface ModelTypes {
    userPasskeys: InferModel<typeof model>
  }
}
export default model
