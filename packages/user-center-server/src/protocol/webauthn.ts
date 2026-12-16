import { z } from 'zod'

const encoded = z.base64url().min(1)
const credential = z.object({
  id: encoded,
  rawId: encoded,
  type: z.literal('public-key'),
  clientExtensionResults: z.object({}),
})

export const registration = z.strictObject({
  challenge: encoded,
  response: credential.extend({
    response: z.object({
      clientDataJSON: encoded,
      attestationObject: encoded,
      transports: z
        .array(
          z
            .string()
            .min(1)
            .max(64)
            .regex(/^[a-z0-9-]+$/u),
        )
        .optional(),
    }),
  }),
})

export const assertion = z.strictObject({
  challenge: encoded,
  response: credential.extend({
    response: z.object({
      clientDataJSON: encoded,
      authenticatorData: encoded,
      signature: encoded,
      userHandle: encoded.optional(),
    }),
  }),
})
