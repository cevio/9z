import { createHash, createHmac, randomBytes, randomInt, randomUUID, scrypt, timingSafeEqual } from 'node:crypto'
import { userAccountForbiddenCode, userLevels } from '@9z/user-center-shared'
import { userLookupSchema } from '@9z/user-center-shared/users'
import type {} from '@ainess/ioredis'
import { defineModel, defineModelOperation, type InferModel } from '@ainess/model'
import type {} from '@ainess/typeorm'
import type { Context } from '@deepseek-ai/cordis'
import { type Repository, In, QueryFailedError } from 'typeorm'
import { z } from 'zod'
import { authorizationClient } from '../clients/authorization-client.js'
import { type User, userEntity } from '../entities/user.js'
import {
  normalizeAccountEmail,
  profileLimits,
  verificationCodeLength,
  verificationCodeMessage,
  verificationCodePattern,
} from '../protocol/account-rules.js'
import type {} from '../services/account-settings.service.js'
import type {} from '../services/mail.service.js'
import type {} from '../services/user-profile-cache.service.js'

const verificationTtlMs = 600_000
const verificationCooldownMs = 60_000
const verificationAttempts = 5
const loginWindowMs = 900_000
const loginAttempts = 10
const scryptOptions = { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 }
const placeholderSalt = Buffer.alloc(16)
const placeholderHash = Buffer.alloc(64)
const encodedPassword = /^scrypt\$([0-9a-f]{32})\$([0-9a-f]{128})$/u

const email = z
  .string()
  .transform(normalizeAccountEmail)
  .pipe(
    z
      .string()
      .max(254)
      .pipe(z.email({ error: '请输入有效的邮箱地址。' })),
  )
// Unicode matching treats a paired surrogate as one code point outside this range.
const unicodeText = z.string().refine(value => !/[\ud800-\udfff]/u.test(value), '包含无效的 Unicode 字符。')
const password = unicodeText.min(1, '请输入密码。').max(1024)
const code = z.string().regex(new RegExp(`^${verificationCodePattern}$`, 'u'), verificationCodeMessage)
export const profileText = unicodeText.trim().refine(value => !value.includes('\0'), '资料不能包含空字符。')
const optionalUrl = profileText
  .max(profileLimits.url)
  .pipe(z.union([z.literal(''), z.url({ protocol: /^https?$/u })]))
  .optional()

const nickname = profileText.min(1, '请输入昵称。').max(profileLimits.nickname)

export const profileFields = z.strictObject({
  nick_name: nickname,
  avatar_url: optionalUrl,
  bio: profileText.max(profileLimits.bio).optional(),
  website_url: optionalUrl,
})

export const accountSchemas = {
  sendRegistrationCode: z.strictObject({ email }),
  register: z.strictObject({ email, password, code, nick_name: nickname }),
  login: z.strictObject({ email, password }),
  updateProfile: profileFields.extend({ userId: z.uuid() }),
  setLevel: userLookupSchema.extend({
    actorId: userLookupSchema.shape.userId,
    level: z.literal([userLevels.member, userLevels.admin]),
  }),
  setForbidden: userLookupSchema.extend({ actorId: userLookupSchema.shape.userId, forbidden: z.boolean() }),
  sendResetCode: z.strictObject({ email }),
  resetPassword: z
    .strictObject({ email, code, password, confirmation: password })
    .refine(input => input.password === input.confirmation, {
      path: ['confirmation'],
      message: '两次输入的新密码需要一致。',
    }),
} as const

export class AccountError extends Error {
  declare readonly code?: string
  readonly status: number
  readonly field?: string
  readonly retryAfter?: number

  constructor(status: number, message: string, field?: string, retryAfter?: number) {
    super(message)
    this.name = 'AccountError'
    this.status = status
    this.field = field
    this.retryAfter = retryAfter
  }
}

export class DisabledAccountError extends AccountError {
  override readonly code = userAccountForbiddenCode

  constructor() {
    super(403, '账号已禁用')
  }
}

type VerificationPurpose = 'register' | 'reset'
type Redis = Context['ioredis']
type VerificationServices = Pick<Context, 'ioredis' | 'userCenterMail' | 'userCenterSettings'>

function profileValues({ nick_name, avatar_url, bio, website_url }: z.infer<typeof profileFields>) {
  return { nick_name, avatar_url: avatar_url || null, bio: bio || null, website_url: website_url || null }
}

const verificationClock = `
local clock = redis.call('TIME')
local now = tonumber(clock[1]) * 1000 + math.floor(tonumber(clock[2]) / 1000)
local function remainingSeconds(nextSend)
  return math.ceil((nextSend - now) / 1000)
end
`

const reserveVerification = `${verificationClock}
local nextSend = tonumber(redis.call('HGET', KEYS[1], 'nextSend') or 0)
local claim = redis.call('HGET', KEYS[1], 'claim')
if nextSend > now or (claim and claim ~= '') then
  return {0, math.max(1, remainingSeconds(nextSend))}
end
nextSend = now + tonumber(ARGV[2])
redis.call('HSET', KEYS[1],
  'revision', ARGV[1],
  'nextSend', nextSend,
  'attempts', ARGV[3],
  'digest', '',
  'claim', '')
redis.call('PEXPIRE', KEYS[1], ARGV[4])
return {1, remainingSeconds(nextSend)}
`

const activateVerification = `${verificationClock}
if redis.call('HGET', KEYS[1], 'revision') ~= ARGV[1] then return {0, 0} end
redis.call('HSET', KEYS[1], 'digest', ARGV[2])
return {1, math.max(0, remainingSeconds(tonumber(redis.call('HGET', KEYS[1], 'nextSend'))))}
`

const discardVerification = `
if redis.call('HGET', KEYS[1], 'revision') == ARGV[1] then
  return redis.call('DEL', KEYS[1])
end
return 0
`

const claimVerification = `
local digest = redis.call('HGET', KEYS[1], 'digest')
if not digest or digest == '' or redis.call('HGET', KEYS[1], 'claim') ~= '' then return 0 end
if tonumber(redis.call('HGET', KEYS[1], 'attempts')) <= 0 then return 0 end
if digest ~= ARGV[1] then
  redis.call('HINCRBY', KEYS[1], 'attempts', -1)
  return 0
end
redis.call('HSET', KEYS[1], 'claim', ARGV[2])
return 1
`

const releaseVerification = `
if redis.call('HGET', KEYS[1], 'claim') == ARGV[1] then
  return redis.call('HSET', KEYS[1], 'claim', '')
end
return 0
`

const finalizeVerification = `
if redis.call('HGET', KEYS[1], 'claim') == ARGV[1] then
  return redis.call('HSET', KEYS[1], 'claim', '', 'digest', '')
end
return 0
`

const countLoginAttempt = `
local attempts = redis.call('INCR', KEYS[1])
if attempts == 1 then redis.call('PEXPIRE', KEYS[1], ARGV[1]) end
return attempts
`

function fingerprint(value: string) {
  return createHash('sha256').update(value).digest('hex')
}

function verificationKey(purpose: VerificationPurpose, address: string) {
  return `9z:user-center:code:${purpose}:${fingerprint(address)}`
}

function verificationDigest(secret: string, purpose: VerificationPurpose, address: string, value: string) {
  return createHmac('sha256', secret)
    .update(JSON.stringify([purpose, address, value]))
    .digest('hex')
}

function duplicateEmail() {
  return new AccountError(409, '此邮箱已注册，请返回登录。', 'email')
}

function invalidCode() {
  return new AccountError(400, '验证码有误或已失效，请重新获取验证码。', 'code')
}

function invalidCredentials() {
  return new AccountError(401, '邮箱或密码不正确。', 'password')
}

function derivePassword(value: string, salt: Buffer) {
  return new Promise<Buffer>((resolve, reject) => {
    scrypt(value, salt, 64, scryptOptions, (error, result) => {
      if (error) reject(error)
      else resolve(result)
    })
  })
}

async function hashPassword(value: string) {
  const salt = randomBytes(16)
  const digest = await derivePassword(value, salt)
  return `scrypt$${salt.toString('hex')}$${digest.toString('hex')}`
}

async function passwordMatches(value: string, stored: string | undefined) {
  const encoded = stored?.match(encodedPassword)
  const salt = encoded ? Buffer.from(encoded[1], 'hex') : placeholderSalt
  const expected = encoded ? Buffer.from(encoded[2], 'hex') : placeholderHash
  const actual = await derivePassword(value, salt)
  return timingSafeEqual(actual, expected) && Boolean(encoded)
}

async function sendVerificationCode(
  { ioredis, userCenterMail, userCenterSettings }: VerificationServices,
  purpose: VerificationPurpose,
  address: string,
  deliver: boolean,
  signal?: AbortSignal,
) {
  const key = verificationKey(purpose, address)
  const revision = randomUUID()
  const [reserved, retryAfter] = (await ioredis.eval(
    reserveVerification,
    1,
    key,
    revision,
    verificationCooldownMs,
    verificationAttempts,
    verificationTtlMs,
  )) as [number, number]
  if (reserved !== 1) throw new AccountError(429, '验证码发送过于频繁，请稍后再试。', 'code', retryAfter)
  try {
    signal?.throwIfAborted()
    if (!deliver) return retryAfter
    const value = String(randomInt(10 ** verificationCodeLength)).padStart(verificationCodeLength, '0')
    const digest = verificationDigest(userCenterSettings.verificationSecret, purpose, address, value)
    await userCenterMail.sendCode(address, value, purpose, signal)
    // Complete the reservation even if the caller disconnects after SMTP accepted the message.
    const [activated, remaining] = (await ioredis.eval(activateVerification, 1, key, revision, digest)) as [
      number,
      number,
    ]
    if (activated !== 1) throw new AccountError(429, '验证码已更新，请使用最新邮件中的验证码。', 'code')
    // A successful reset request reports the same wait whether delivery was needed or not.
    return purpose === 'reset' ? retryAfter : remaining
  } catch (error) {
    // A newer send keeps its own reservation. The primary failure still determines the response.
    await ioredis.eval(discardVerification, 1, key, revision).catch(() => undefined)
    throw error
  }
}

async function withVerifiedCode<T>(
  redis: Redis,
  secret: string,
  purpose: VerificationPurpose,
  address: string,
  value: string,
  action: () => Promise<T>,
) {
  const key = verificationKey(purpose, address)
  const digest = verificationDigest(secret, purpose, address, value)
  const claim = randomUUID()
  if (Number(await redis.eval(claimVerification, 1, key, digest, claim)) !== 1) throw invalidCode()
  let result: T
  try {
    result = await action()
  } catch (error) {
    // Only the same claim can be released, so a later send cannot be rolled back.
    await redis.eval(releaseVerification, 1, key, claim).catch(() => undefined)
    throw error
  }
  // A failed cleanup leaves the committed code locked against replay until it expires.
  await redis.eval(finalizeVerification, 1, key, claim).catch(() => undefined)
  return result
}

function loginKey(address: string) {
  return `9z:user-center:login:${fingerprint(address)}`
}

const model = defineModel('userAccount', {
  sendRegistrationCode: defineModelOperation({
    schema: accountSchemas.sendRegistrationCode,
    inject: ['typeorm', 'ioredis', 'userCenterMail', 'userCenterSettings'],
    async execute({ email }, { signal }, services) {
      signal?.throwIfAborted()
      if (await services.typeorm.getRepository(userEntity).existsBy({ email })) throw duplicateEmail()
      signal?.throwIfAborted()
      return sendVerificationCode(services, 'register', email, true, signal)
    },
  }),

  register: defineModelOperation({
    schema: accountSchemas.register,
    inject: ['typeorm', 'ioredis', 'userCenterSettings'],
    async execute({ email, password, code, nick_name }, { signal }, { typeorm, ioredis, userCenterSettings }) {
      signal?.throwIfAborted()
      return withVerifiedCode(ioredis, userCenterSettings.verificationSecret, 'register', email, code, async () => {
        signal?.throwIfAborted()
        const passwordHash = await hashPassword(password)
        signal?.throwIfAborted()
        try {
          await typeorm
            .getRepository(userEntity)
            .insert({ id: randomUUID(), email, nick_name, password_hash: passwordHash })
        } catch (error) {
          if (
            error instanceof QueryFailedError &&
            (error.driverError as { constraint?: string }).constraint === 'users_email_unique'
          ) {
            throw duplicateEmail()
          }
          throw error
        }
        await ioredis.del(loginKey(email)).catch(() => undefined)
      })
    },
  }),

  login: defineModelOperation({
    schema: accountSchemas.login,
    inject: ['typeorm', 'ioredis', 'micro'],
    async execute({ email, password }, { signal }, { typeorm, ioredis, micro }) {
      signal?.throwIfAborted()
      const key = loginKey(email)
      const attempts = await ioredis.eval(countLoginAttempt, 1, key, loginWindowMs)
      if (Number(attempts) > loginAttempts) throw new AccountError(429, '登录尝试过多，请稍后再试。')
      signal?.throwIfAborted()
      const authTime = Date.now()
      const user = await typeorm.getRepository(userEntity).findOne({
        where: { email },
        select: { id: true, password_hash: true },
      })
      if (!(await passwordMatches(password, user?.password_hash)) || !user) throw invalidCredentials()
      signal?.throwIfAborted()
      const current = await typeorm.transaction(async transaction => {
        // Read the epoch under the same row lock used by password reset and account disabling.
        const account = await transaction.getRepository(userEntity).findOne({
          where: { id: user.id, password_hash: user.password_hash },
          select: { id: true, forbidden: true },
          lock: { mode: 'pessimistic_read' },
        })
        if (!account) throw invalidCredentials()
        if (account.forbidden) return null
        const credentialEpoch = await authorizationClient(micro, signal)('readEpoch', { userId: account.id })
        return { userId: account.id, authTime, credentialEpoch }
      })
      await ioredis.del(key).catch(() => undefined)
      if (!current) throw new DisabledAccountError()
      return current
    },
  }),

  updateProfile: defineModelOperation({
    schema: accountSchemas.updateProfile,
    inject: ['typeorm', 'userProfileCache'],
    async execute({ userId, ...profile }, { signal }, { typeorm, userProfileCache }) {
      signal?.throwIfAborted()
      const { affected } = await typeorm
        .getRepository(userEntity)
        .update({ id: userId, forbidden: false }, profileValues(profile))
      if (affected !== 1) throw new AccountError(401, '请登录后修改个人信息。')
      await userProfileCache.refresh(userId)
    },
  }),

  setLevel: defineModelOperation({
    schema: accountSchemas.setLevel,
    inject: ['typeorm', 'userProfileCache'],
    async execute({ actorId, userId, level }, { signal }, { typeorm, userProfileCache }) {
      signal?.throwIfAborted()
      if (actorId === userId) throw new AccountError(403, '不能修改自己的账号等级。')
      await typeorm.transaction(async transaction => {
        const users = transaction.getRepository(userEntity)
        const target = await managedAccount(users, actorId, userId)
        if (target.level === userLevels.superAdmin) throw new AccountError(403, '不能在后台修改超级管理员等级。')
        signal?.throwIfAborted()
        await users.update({ id: userId }, { level })
      })
      await userProfileCache.refresh(userId)
    },
  }),

  setForbidden: defineModelOperation({
    schema: accountSchemas.setForbidden,
    inject: ['typeorm', 'micro'],
    async execute({ actorId, userId, forbidden }, { signal }, { typeorm, micro }) {
      signal?.throwIfAborted()
      if (actorId === userId) throw new AccountError(403, '不能更改自己的禁用状态。')
      await typeorm.transaction(async transaction => {
        const users = transaction.getRepository(userEntity)
        const target = await managedAccount(users, actorId, userId)
        if (target.forbidden === forbidden) return

        signal?.throwIfAborted()
        await users.update({ id: userId }, { forbidden })
        if (forbidden) await authorizationClient(micro, signal)('revoke', { userId })
      })
    },
  }),

  sendResetCode: defineModelOperation({
    schema: accountSchemas.sendResetCode,
    inject: ['typeorm', 'ioredis', 'userCenterMail', 'userCenterSettings'],
    async execute({ email }, { signal }, services) {
      signal?.throwIfAborted()
      const deliver = await services.typeorm.getRepository(userEntity).existsBy({ email })
      signal?.throwIfAborted()
      return sendVerificationCode(services, 'reset', email, deliver, signal)
    },
  }),

  resetPassword: defineModelOperation({
    schema: accountSchemas.resetPassword,
    inject: ['typeorm', 'ioredis', 'userCenterSettings', 'micro'],
    async execute({ email, code, password }, { signal }, { typeorm, ioredis, userCenterSettings, micro }) {
      signal?.throwIfAborted()
      const users = typeorm.getRepository(userEntity)
      const observed = await users.findOne({ where: { email }, select: { id: true, password_hash: true } })
      signal?.throwIfAborted()
      return withVerifiedCode(ioredis, userCenterSettings.verificationSecret, 'reset', email, code, async () => {
        signal?.throwIfAborted()
        if (!observed) throw invalidCode()
        const passwordHash = await hashPassword(password)
        await typeorm.transaction(async transaction => {
          signal?.throwIfAborted()
          // A late reset may outlive its Redis claim. It must not overwrite a newer password.
          const result = await transaction
            .getRepository(userEntity)
            .update({ id: observed.id, password_hash: observed.password_hash }, { password_hash: passwordHash })
          if (result.affected !== 1) throw invalidCode()
          await authorizationClient(micro, signal)('revoke', { userId: observed.id })
        })
        await ioredis.del(loginKey(email)).catch(() => undefined)
      })
    },
  }),
})

declare module '@ainess/model' {
  interface ModelTypes {
    userAccount: InferModel<typeof model>
  }
}

export default model

async function managedAccount(users: Repository<User>, actorId: string, userId: string) {
  // Lock both accounts in a consistent order when administrators act on each other.
  const accounts = await users.find({
    where: { id: In([actorId, userId]) },
    select: { id: true, level: true, forbidden: true },
    order: { id: 'ASC' },
    lock: { mode: 'pessimistic_write' },
  })
  const actor = accounts.find(account => account.id === actorId)
  if (actor?.level !== userLevels.superAdmin || actor.forbidden) throw new AccountError(403, '没有管理账号的权限。')
  const target = accounts.find(account => account.id === userId)
  if (!target) throw new AccountError(404, '账号不存在。')
  return target
}
