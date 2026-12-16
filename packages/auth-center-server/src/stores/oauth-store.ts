import { digest, lifetime, secret } from './credentials.js'
import type { Redis, Cluster } from 'ioredis'

const prefix = '9z:oauth'
const read = "return redis.call('GET',KEYS[1])"
const now = () => Math.floor(Date.now() / 1000)
const segment = '[a-zA-Z0-9_-]{43}'
const tokenPattern = new RegExp(`^(${segment})[.](${segment})[.]${segment}$`)
export const requestPattern = new RegExp(`^${segment}[.]${segment}$`)
type Client = { name: string; redirects: string[]; refresh: boolean }
type Target = { clientId: string; resource: string }
type Approval = Target & { userId: string; epoch: string | null; authTime: number; scopes: string[] }
type Pending = Target & {
  clientName: string
  redirect: string
  challenge: string
  refresh: boolean
  browser: string
  state?: string
  requested?: string[]
  review?: { session: string; selected: string[] }
  page?: { session: string; proof: string; version: string; shown: string[]; epoch: string | null }
}
export type Grant = Approval & {
  grantId: string
  redirect: string
  challenge: string
  allowRefresh: boolean
  expires: number
  code?: string
  codeUntil?: number
  access?: string
  accessUntil?: number
  refresh?: string
  revoked?: boolean
}
function slot(target: Target) {
  return digest(JSON.stringify([target.clientId, target.resource]))
}
function pendingKey(ref: string) {
  return `${prefix}:{${ref.split('.')[0]}}:pending:${digest(ref)}`
}
function key(tag: string, user: string) {
  return `${prefix}:{${tag}}:grant:${user}`
}
function route(token: string) {
  const match = tokenPattern.exec(token)
  return match && key(match[1], match[2])
}
function owner(target: Target, userId: string) {
  return digest(`${slot(target)}:${userId}`)
}
function grantKey(grant: Grant) {
  return key(slot(grant), owner(grant, grant.userId))
}
function used(k: string, hash: string) {
  return `${k}:used:${hash}`
}
const consume = `
if redis.call('GET',KEYS[1])~=ARGV[1] then return 0 end
if #KEYS==2 then
 local current=redis.call('GET',KEYS[2])
 if (current and cjson.decode(current).grantId or '')~=ARGV[2] then return 0 end
 redis.call('SET',KEYS[2],ARGV[3],'EX',ARGV[4])
end
redis.call('DEL',KEYS[1])
return 1`
const rotate = `
local current=redis.call('GET',KEYS[1])
if not current then return 0 end
if #KEYS==2 and redis.call('GET',KEYS[2])==cjson.decode(current).grantId then
 local grant=cjson.decode(current)
 grant.revoked=true
 redis.call('SET',KEYS[1],cjson.encode(grant),'KEEPTTL')
 return 0
end
if current~=ARGV[1] then return 0 end
if #KEYS==2 then redis.call('SET',KEYS[2],ARGV[3],'PX',math.max(1,redis.call('PTTL',KEYS[1]))) end
redis.call('SET',KEYS[1],ARGV[2],'KEEPTTL')
return 1`

export class OAuthStore {
  constructor(private redis: Redis | Cluster) {}
  private async get<T>(key: string): Promise<T | null> {
    const value = await this.redis.eval(read, 1, key)
    return typeof value === 'string' ? JSON.parse(value) : null
  }
  async register(client: Client) {
    const count = (await this.redis.eval(
      "local n=redis.call('INCR',KEYS[1]); if n==1 then redis.call('EXPIRE',KEYS[1],60) end; return n",
      1,
      `${prefix}:registrations`,
    )) as number
    if (count > 60) return null
    const id = secret()
    await this.redis.set(
      `${prefix}:client:${digest(id)}`,
      JSON.stringify(client),
      'EX',
      lifetime.refresh + lifetime.request,
    )
    return id
  }
  client(id: string) {
    return this.get<Client>(`${prefix}:client:${digest(id)}`)
  }
  async prepare(data: Pending) {
    const ref = `${slot(data)}.${secret()}`
    await this.redis.set(pendingKey(ref), JSON.stringify(data), 'EX', lifetime.request)
    return ref
  }
  pending(ref: string) {
    return requestPattern.test(ref) ? this.get<Pending>(pendingKey(ref)) : null
  }
  async display(ref: string, pending: Pending, page: Pending['page'], review?: Pending['review']) {
    return (
      (await this.redis.eval(
        "if redis.call('GET',KEYS[1])~=ARGV[1] then return 0 end; redis.call('SET',KEYS[1],ARGV[2],'KEEPTTL');return 1",
        1,
        pendingKey(ref),
        JSON.stringify(pending),
        JSON.stringify({ ...pending, page, review }),
      )) === 1
    )
  }
  async deny(ref: string, pending: Pending) {
    return (await this.redis.eval(consume, 1, pendingKey(ref), JSON.stringify(pending))) === 1
  }
  previous(target: Target, userId: string) {
    return this.get<Grant>(key(slot(target), owner(target, userId)))
  }
  async approve(ref: string, pending: Pending, approval: Approval) {
    const user = owner(pending, approval.userId)
    const code = `${slot(pending)}.${user}.${secret()}`
    const record: Grant = {
      ...approval,
      grantId: secret(),
      code: digest(code),
      codeUntil: now() + lifetime.code,
      redirect: pending.redirect,
      challenge: pending.challenge,
      allowRefresh: pending.refresh,
      expires: now() + lifetime.refresh,
    }
    const ok = await this.redis.eval(
      consume,
      2,
      pendingKey(ref),
      key(slot(pending), user),
      JSON.stringify(pending),
      pending.page?.version ?? '',
      JSON.stringify(record),
      lifetime.refresh,
    )
    return ok === 1 ? code : null
  }
  read(token: string) {
    const grant = route(token)
    return grant ? this.get<Grant>(grant) : null
  }
  async revokeIfReused(grant: Grant, hash: string) {
    const id = await this.redis.eval(read, 1, used(grantKey(grant), hash))
    if (id === grant.grantId) await this.revoke(grant)
  }
  async revoke(grant: Grant) {
    const k = grantKey(grant)
    await this.redis.eval(
      "local v=redis.call('GET',KEYS[1]);if v and cjson.decode(v).grantId==ARGV[1] then redis.call('SET',KEYS[1],ARGV[2],'KEEPTTL') end;return 1",
      1,
      k,
      grant.grantId,
      JSON.stringify({ ...grant, revoked: true }),
    )
  }
  async exchange(token: string, grant: Grant, scopes: string[], refresh: boolean) {
    const k = route(token)
    if (!k || grant.revoked || grant.expires <= now()) return null
    const hash = digest(token)
    if (refresh && grant.refresh !== hash) return null
    if (!refresh && (grant.code !== hash || !grant.codeUntil || grant.codeUntil <= now())) return null
    const issue = () => `${token.slice(0, token.lastIndexOf('.'))}.${secret()}`
    const access_token = issue()
    const refresh_token = grant.allowRefresh ? issue() : undefined
    const expires_in = Math.min(lifetime.access, grant.expires - now())
    const next: Grant = {
      ...grant,
      scopes,
      code: undefined,
      codeUntil: undefined,
      access: digest(access_token),
      accessUntil: now() + expires_in,
      refresh: refresh_token && digest(refresh_token),
    }
    const keys = refresh ? [k, used(k, hash)] : [k]
    const ok = await this.redis.eval(
      rotate,
      keys.length,
      ...keys,
      JSON.stringify(grant),
      JSON.stringify(next),
      grant.grantId,
    )
    if (ok !== 1) return null
    return {
      access_token,
      ...(refresh_token && { refresh_token }),
      expires_in,
      token_type: 'Bearer',
      scope: scopes.join(' '),
    }
  }
}
