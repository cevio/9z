import type { MicroClient } from '@ainess/micro'
import { RpcError } from '@ainess/rpc'
import { z } from 'zod'
import { authCenter, AuthorizationScene, loginChallengePattern } from './authorization-scene.js'

export { authCenter, authContinueLocation, authContinuePath } from './authorization-scene.js'
export const webAuthorizationMethod = 'authorization.web'
export const loginChallengeSchema = z.string().regex(loginChallengePattern)
const continueView = z.strictObject({
  href: z.string(),
  actionLabel: z.string().optional(),
  context: z.strictObject({ label: z.string(), value: z.string() }).optional(),
})

export type AuthorizationContinueView = z.infer<typeof continueView>

const cookie = z.string().regex(/^[\t\x20-\x7e\x80-\xff]*$/u)
const flow = z.strictObject({ challenge: loginChallengeSchema, cookie })
const account = z.strictObject({ userId: z.uuid() })
const credentialEpoch = z.string().min(1).nullable()
const identity = z.strictObject({ userId: z.uuid(), authTime: z.int().positive(), sessionId: z.string().optional() })
const checkedIdentity = identity.omit({ sessionId: true }).extend({ credentialEpoch })
export type VerifiedIdentity = z.infer<typeof identity>
export type VerifiedLoginProof = z.infer<typeof checkedIdentity>
const response = z.strictObject({
  status: z.int().min(200).max(599),
  body: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])),
  headers: z.record(z.string(), z.array(z.string())),
  view: continueView.optional(),
})

export const webAuthorizationRequest = z.strictObject({
  scene: z.literal(AuthorizationScene.Web),
  cookie,
  params: z.unknown().optional(),
})

export const webAuthorizationInputs = {
  check: webAuthorizationRequest,
  inspect: flow,
  apply: z.strictObject({ flow, identity: checkedIdentity }),
  identity: z.strictObject({ cookie }),
  readEpoch: account,
  revoke: account,
}

const command = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('check'), input: webAuthorizationInputs.check }),
  z.strictObject({ action: z.literal('inspect'), input: webAuthorizationInputs.inspect }),
  z.strictObject({ action: z.literal('apply'), input: webAuthorizationInputs.apply }),
  z.strictObject({ action: z.literal('identity'), input: webAuthorizationInputs.identity }),
  z.strictObject({ action: z.literal('readEpoch'), input: webAuthorizationInputs.readEpoch }),
  z.strictObject({ action: z.literal('revoke'), input: webAuthorizationInputs.revoke }),
])

const results = {
  check: z.discriminatedUnion('kind', [
    z.strictObject({ kind: z.literal('ready'), response }),
    z.strictObject({ kind: z.literal('login_required'), response, flow }),
  ]),
  inspect: z.null(),
  apply: response,
  identity: identity.nullable(),
  readEpoch: credentialEpoch,
  revoke: z.null(),
}

const failure = z.strictObject({
  ok: z.literal(false),
  error: z.strictObject({ status: z.int().min(400).max(599), message: z.string(), code: z.string().optional() }),
})

const success = z.strictObject({ ok: z.literal(true), value: z.unknown() })
const replySchema = z.discriminatedUnion('ok', [success, failure])

type WebAuthorizationCommand = z.infer<typeof command>
export type WebAuthorizationAction = WebAuthorizationCommand['action']
export type WebAuthorizationInput<A extends WebAuthorizationAction> = Extract<
  WebAuthorizationCommand,
  { action: A }
>['input']
export type WebAuthorizationResult<A extends WebAuthorizationAction> = z.infer<(typeof results)[A]>
export type AuthorizationFailure = z.infer<typeof failure>['error']
export type AuthorizationResponse = z.infer<typeof response>

const encoder = new TextEncoder()
const decoder = new TextDecoder('utf-8', { fatal: true })

export function encodeAuthorizationCommand<A extends WebAuthorizationAction>(
  action: A,
  input: WebAuthorizationInput<A>,
) {
  return encoder.encode(JSON.stringify({ action, input }))
}

export function decodeAuthorizationCommand(data: Uint8Array) {
  return command.parse(JSON.parse(decoder.decode(data)))
}

export function encodeAuthorizationResult<A extends WebAuthorizationAction>(
  action: A,
  value: WebAuthorizationResult<A>,
) {
  return encoder.encode(JSON.stringify({ ok: true, value: results[action].parse(value) }))
}

export function encodeAuthorizationFailure(error: AuthorizationFailure) {
  return encoder.encode(JSON.stringify({ ok: false, error }))
}

export function decodeAuthorizationResult<A extends WebAuthorizationAction>(action: A, data: Uint8Array) {
  const reply = replySchema.parse(JSON.parse(decoder.decode(data)))
  if (!reply.ok) return reply
  return { ok: true as const, value: results[action].parse(reply.value) as WebAuthorizationResult<A> }
}

export async function requestAuthorization<A extends WebAuthorizationAction>(
  micro: Pick<MicroClient, 'request'>,
  action: A,
  input: WebAuthorizationInput<A>,
  signal?: AbortSignal,
) {
  const command = encodeAuthorizationCommand(action, input)
  const reply = await micro.request(authCenter, webAuthorizationMethod, command, { signal })
  try {
    return decodeAuthorizationResult(action, reply)
  } catch (cause) {
    throw new RpcError('INTERNAL', 'Invalid authorization response', { cause })
  }
}
