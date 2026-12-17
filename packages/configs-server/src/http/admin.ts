import { requestAuthorization } from '@9z/auth-center-shared'
import { getUserLevel, isSuperAdmin } from '@9z/user-center-shared/users'
import type { MicroClient } from '@ainess/micro'
import { RpcError } from '@ainess/rpc'

export async function currentAdmin(micro: MicroClient, cookie: string, signal: AbortSignal) {
  if (!cookie) return null
  const session = await requestAuthorization(micro, 'identity', { cookie }, signal)
  if (!session.ok) throw new RpcError('UNAVAILABLE', 'Session verification failed')
  if (!session.value) return null
  const { userId } = session.value
  return { userId, isSuperAdmin: isSuperAdmin(await getUserLevel(micro, userId, { signal })) }
}
