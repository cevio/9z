import { currentEpoch, digest, lifetime, secret } from './credentials.js'
import type { Cluster, Redis } from 'ioredis'
import type { VerifiedIdentity, VerifiedLoginProof } from '@9z/auth-center-shared'

export const WEB_FLOW_AGE = 15 * 60
export const WEB_SESSION_AGE = 7 * 24 * 60 * 60

type Flow = { continuation?: string; bindingHash: string; returnTo: string }

const namespace = '9z:auth-center:web'
const sessionToken = /^([A-Za-z0-9_-]{43})\.[A-Za-z0-9_-]{43}$/
const readPrimary = "return redis.call('GET', KEYS[1])"

const loadBoundFlow = `
local raw = redis.call('GET', KEYS[1])
if not raw then return nil end
local flow = cjson.decode(raw)
if flow.bindingHash ~= ARGV[1] then return nil end
`

const completeFlow = `${loadBoundFlow}
redis.call('SET', KEYS[2], ARGV[2], 'EX', ARGV[3])
redis.call('DEL', KEYS[1])
return { flow.returnTo, flow.continuation or '' }
`

function flowKey(slot: string) {
  return `${namespace}:{${slot}}:flow`
}

function sessionKey(slot: string, sessionId: string) {
  return `${namespace}:{${slot}}:session:${sessionId}`
}

function revocationKey(userId: string) {
  return `${namespace}:revoked:${digest(userId)}`
}

function encodeProof({ userId, authTime, credentialEpoch }: VerifiedLoginProof) {
  return JSON.stringify({ userId, authTime, credentialEpoch })
}

export class RedisWebAuthorizationStore {
  constructor(private readonly redis: Redis | Cluster) {}

  async begin({
    returnTo,
    continuation,
  }: {
    returnTo: string
    continuation?: string
  }): Promise<{ challenge: string; binding: string }> {
    const challenge = secret()
    const binding = secret()
    const flow: Flow = { bindingHash: digest(binding), returnTo, continuation }
    await this.redis.set(flowKey(digest(challenge)), JSON.stringify(flow), 'EX', WEB_FLOW_AGE)
    return { challenge, binding }
  }

  async read(challenge: string, binding: string): Promise<{ returnTo: string } | null> {
    const returnTo = await this.redis.eval(
      `${loadBoundFlow}\nreturn flow.returnTo`,
      1,
      flowKey(digest(challenge)),
      digest(binding),
    )
    return typeof returnTo === 'string' ? { returnTo } : null
  }

  async finish(
    challenge: string,
    binding: string,
    identity: VerifiedLoginProof,
  ): Promise<{ token: string; maxAge: number; returnTo: string; continuation?: string } | null> {
    const slot = digest(challenge)
    const token = `${slot}.${secret()}`
    const key = sessionKey(slot, digest(token))
    // The flow and its new session use the same Cluster slot so one operation can issue and consume.
    const result = (await this.redis.eval(
      completeFlow,
      2,
      flowKey(slot),
      key,
      digest(binding),
      encodeProof(identity),
      WEB_SESSION_AGE,
    )) as [returnTo: string, continuation: string] | null
    if (!result) return null
    const [returnTo, continuation] = result
    if (await this.isRevoked(identity)) {
      await this.redis.del(key)
      return null
    }
    return { token, maxAge: WEB_SESSION_AGE, returnTo, ...(continuation && { continuation }) }
  }

  async findSession(token: string): Promise<VerifiedIdentity | null> {
    const match = sessionToken.exec(token)
    if (!match) return null
    const sessionId = digest(token)
    const raw = await this.redis.eval(readPrimary, 1, sessionKey(match[1], sessionId))
    if (typeof raw !== 'string') return null
    const proof = JSON.parse(raw) as VerifiedLoginProof
    if (await this.isRevoked(proof)) return null
    return { userId: proof.userId, authTime: proof.authTime, sessionId }
  }

  async revokeSession(token: string): Promise<void> {
    const match = sessionToken.exec(token)
    if (match) await this.redis.del(sessionKey(match[1], digest(token)))
  }

  async readEpoch(userId: string): Promise<string | null> {
    const epoch = await this.redis.eval(readPrimary, 1, revocationKey(userId))
    return typeof epoch === 'string' ? epoch : null
  }

  async revokeUser(userId: string): Promise<void> {
    await this.redis.set(
      revocationKey(userId),
      `epoch:${secret()}`,
      'EX',
      WEB_FLOW_AGE + Math.max(WEB_SESSION_AGE, lifetime.refresh),
    )
  }

  private async isRevoked({ userId, credentialEpoch }: VerifiedLoginProof): Promise<boolean> {
    if (credentialEpoch === undefined) return true
    return !currentEpoch(credentialEpoch, await this.readEpoch(userId))
  }
}
