import { loginChallengeSchema } from '@9z/auth-center-shared'
import { z } from 'zod'
import { authorizationClient } from '../../clients/authorization-client.js'
import { respondAuthorization } from '../../http/account-route.js'
import { passkeySubmission, passkeyOptions } from '../../http/passkey-route.js'
import { passkeySchemas } from '../../models/passkey.model.js'

const login = z.looseObject({ loginChallenge: loginChallengeSchema })

export default passkeySubmission('login', async (ctx, { body, cookie, ...site }, call) => {
  const { loginChallenge, ...input } = login.parse(body)
  const request = passkeySchemas.authenticate.parse({ ...site, context: { loginChallenge }, input })
  const authorize = authorizationClient(ctx.micro, call.signal)
  const flow = { challenge: loginChallenge, cookie }
  await authorize('inspect', flow)
  const result = await ctx.models.userPasskeys.authenticate(request, call)
  if (result.options) return passkeyOptions(result.options)
  return respondAuthorization(await authorize('apply', { flow, identity: result.identity }))
})
