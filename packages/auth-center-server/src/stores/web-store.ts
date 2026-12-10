import { createHash, randomBytes } from 'node:crypto'
import type { Cluster, Redis } from 'ioredis'
import type { VerifiedIdentity, VerifiedLoginProof } from '../adapters/base-authorization-adapter.js'

export const WEB_FLOW_AGE = 15 * 60
export const WEB_SESSION_AGE = 7 * 24 * 60 * 60

type Flow = { bindingHash: string; returnTo: string; identity?: VerifiedLoginProof }

const namespace = '9z:auth-center:web'
const sessionToken = /^([A-Za-z0-9_-]{43})\.[A-Za-z0-9_-]{43}$/
const readPrimary = "return redis.call('GET', KEYS[1])"

const loadBoundFlow = `
local raw = redis.call('GET', KEYS[1])
if not raw then return nil end
local flow = cjson.decode(raw)
if flow.bindingHash ~= ARGV[1] then return nil end
`

const holdFlow = `${loadBoundFlow}
local identity = cjson.decode(ARGV[2])
if flow.identity then
  if flow.identity.userId == identity.userId then return 1 end
  return nil
end
flow.identity = identity
redis.call('SET', KEYS[1], cjson.encode(flow), 'KEEPTTL')
return 1
`

const completeFlow = `${loadBoundFlow}
local identity = cjson.decode(ARGV[2])
if flow.identity then
  if flow.identity.userId ~= identity.userId then return nil end
  identity = flow.identity
end
local encoded = cjson.encode(identity)
redis.call('SET', KEYS[2], encoded, 'EX', ARGV[3])
redis.call('DEL', KEYS[1])
return { flow.returnTo, encoded }
`

function secret() {
  return randomBytes(32).toString('base64url')
}

function digest(value: string) {
  return createHash('sha256').update(value).digest('base64url')
}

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

  async begin({ returnTo }: { returnTo: string }): Promise<{ challenge: string; binding: string }> {
    const challenge = secret()
    const binding = secret()
    const flow: Flow = { bindingHash: digest(binding), returnTo }
    await this.redis.set(flowKey(digest(challenge)), JSON.stringify(flow), 'EX', WEB_FLOW_AGE)
    return { challenge, binding }
  }

  async read(
    challenge: string,
    binding: string,
  ): Promise<{ returnTo: string; identity: VerifiedLoginProof | null } | null> {
    const raw = await this.redis.eval(`${loadBoundFlow}\nreturn raw`, 1, flowKey(digest(challenge)), digest(binding))
    if (typeof raw !== 'string') return null
    const { returnTo, identity = null } = JSON.parse(raw) as Flow
    if (identity && (await this.isRevoked(identity))) return null
    return { returnTo, identity }
  }

  async hold(challenge: string, binding: string, identity: VerifiedLoginProof): Promise<boolean> {
    if (await this.isRevoked(identity)) return false
    const held = await this.redis.eval(holdFlow, 1, flowKey(digest(challenge)), digest(binding), encodeProof(identity))
    return held === 1
  }

  async finish(
    challenge: string,
    binding: string,
    identity: VerifiedLoginProof,
  ): Promise<{ token: string; maxAge: number; returnTo: string } | null> {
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
    )) as [returnTo: string, identity: string] | null
    if (!result) return null
    const [returnTo, stored] = result
    if (await this.isRevoked(JSON.parse(stored) as VerifiedLoginProof)) {
      await this.redis.del(key)
      return null
    }
    return { token, maxAge: WEB_SESSION_AGE, returnTo }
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
    await this.redis.set(revocationKey(userId), `epoch:${secret()}`, 'EX', WEB_FLOW_AGE + WEB_SESSION_AGE)
  }

  private async isRevoked({ userId, authTime, credentialEpoch }: VerifiedLoginProof): Promise<boolean> {
    const epoch = await this.readEpoch(userId)
    if (epoch === null) return false
    if (credentialEpoch !== undefined) return credentialEpoch !== epoch

    // Legacy proofs remain readable until their original clock cutoff or a new reset revokes them.
    const cutoff = Number(epoch)
    return !Number.isFinite(cutoff) || authTime <= cutoff
  }
}
