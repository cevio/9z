import { createHash } from 'node:crypto'
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@ainess/ioredis'
import { passkeyVerificationRequired } from '../protocol/passkeys.js'
import { AccountError } from './account.model.js'
import type { PasskeyOwner } from './passkey.model.js'

const verificationWindowMs = 300_000

class VerificationRequired extends AccountError {
  override readonly code = passkeyVerificationRequired
  constructor() {
    super(403, '请先验证身份。')
  }
}

function verifiedKey({ session, origin }: PasskeyOwner) {
  return `9z:user-center:passkey:verified:${origin}:${session.sessionId}`
}

export async function requireRecent(redis: Context['ioredis'], owner: PasskeyOwner) {
  if (Date.now() - owner.session.authTime < verificationWindowMs) return
  if (!(await redis.exists(verifiedKey(owner)))) throw new VerificationRequired()
}

export async function confirmRecent(redis: Context['ioredis'], owner: PasskeyOwner) {
  await redis.set(verifiedKey(owner), '1', 'PX', verificationWindowMs)
}

export const ceremonyTimeout = 120_000

// A new challenge belongs to exactly one origin, operation and login flow or authenticated session.
export function challenges(
  redis: Context['ioredis'],
  origin: string,
  purpose: 'login' | 'verify' | 'register',
  binding: string,
) {
  function key(challenge: string) {
    const digest = createHash('sha256')
      .update(JSON.stringify([origin, purpose, binding, challenge]))
      .digest('hex')
    return `9z:user-center:passkey:challenge:${digest}`
  }
  return {
    async issue(options: { challenge: string }) {
      await redis.set(key(options.challenge), '1', 'PX', ceremonyTimeout + 30_000)
    },
    async consume(challenge: string) {
      return (await redis.del(key(challenge))) === 1
    },
  }
}
