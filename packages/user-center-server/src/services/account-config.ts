import { z } from 'zod'

export const verificationSettings = z.strictObject({ secret: z.string().min(32) })

export const passkeySettings = z
  .strictObject({
    rpId: z.union([z.literal('localhost'), z.string().regex(z.regexes.domain)]),
    origins: z.array(z.string()).min(1),
  })
  .refine(
    ({ rpId, origins }) =>
      origins.every(value => {
        const url = URL.parse(value)
        return (
          url?.origin === value &&
          z.regexes.hostname.test(url.hostname) &&
          (url.hostname === rpId || url.hostname.endsWith(`.${rpId}`)) &&
          (url.protocol === 'https:' || (url.protocol === 'http:' && url.hostname === 'localhost'))
        )
      }),
    '通行密钥来源须为 RP ID 本身或其子域的 HTTPS 来源，本机可用 http://localhost。',
  )
  .optional()

export const smtpFields = z.strictObject({
  host: z.string().trim().min(1),
  port: z.number().int().min(1).max(65_535),
  tls: z.enum(['starttls', 'tls', 'none']),
  username: z.string().min(1).optional(),
  password: z.string().min(1).optional(),
  from: z.strictObject({ name: z.string().trim().min(1).optional(), address: z.email() }),
})

export const smtpConfigSchema = smtpFields.transform(({ username, password, ...smtp }, context) => {
  if (username === undefined && password === undefined) return { ...smtp, auth: undefined }
  if (username !== undefined && password !== undefined) return { ...smtp, auth: { user: username, pass: password } }
  context.addIssue({ code: 'custom', message: 'SMTP username and password must be configured together' })
  return z.NEVER
})
