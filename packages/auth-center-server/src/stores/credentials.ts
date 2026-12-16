import { createHash, randomBytes } from 'node:crypto'

export const lifetime = { request: 600, code: 60, access: 3600, refresh: 30 * 86400 }
export const secret = () => randomBytes(32).toString('base64url')
export const digest = (value: string) => createHash('sha256').update(value).digest('base64url')

// A reset marker outlives every credential issued before that reset.
export function currentEpoch(recorded: string | null, current: string | null) {
  return current === null || current === recorded
}
