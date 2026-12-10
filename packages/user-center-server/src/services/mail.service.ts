import { readConfigValue, subscribeConfig } from '@ainess/config-center-client'
import { defineService, type InferService } from '@ainess/framework'
import { createTransport } from 'nodemailer'
import { z } from 'zod'
import { userCenter } from '@9z/user-center-shared'

const smtpConfigSchema = z
  .strictObject({
    host: z.string().trim().min(1),
    port: z.number().int().min(1).max(65_535),
    tls: z.enum(['starttls', 'tls', 'none']),
    username: z.string().min(1).optional(),
    password: z.string().min(1).optional(),
    from: z.strictObject({ name: z.string().trim().min(1).optional(), address: z.email() }),
  })
  .transform(({ username, password, ...smtp }, context) => {
    if (username === undefined && password === undefined) return { ...smtp, auth: undefined }
    if (username !== undefined && password !== undefined) return { ...smtp, auth: { user: username, pass: password } }
    context.addIssue({ code: 'custom', message: 'SMTP username and password must be configured together' })
    return z.NEVER
  })

const smtpPath = ['smtp']
const subjects = { register: '注册验证码', reset: '找回密码验证码' }

const service = defineService(
  'userCenterMail',
  subscribeConfig({
    subscriptions: [{ namespace: userCenter, paths: [smtpPath] }],
    parse: snapshot => smtpConfigSchema.parse(readConfigValue(snapshot, userCenter, smtpPath)),
    setup(ctx, { config }) {
      const { host, port, tls, from, auth } = config.initial
      const lifetime = new AbortController()
      const transporter = createTransport({
        host,
        port,
        secure: tls === 'tls',
        requireTLS: tls === 'starttls',
        ignoreTLS: tls === 'none',
        connectionTimeout: 10_000,
        greetingTimeout: 10_000,
        socketTimeout: 15_000,
        auth,
      })
      ctx.effect(() => () => {
        lifetime.abort()
        transporter.close()
      })
      return {
        async sendCode(
          email: string,
          code: string,
          purpose: keyof typeof subjects,
          signal?: AbortSignal,
        ): Promise<void> {
          const subject = subjects[purpose]
          await transporter.sendMail({
            from: { name: from.name ?? '', address: from.address },
            to: email,
            subject,
            text: `您的${subject}为 ${code}。`,
            signal: signal ? AbortSignal.any([signal, lifetime.signal]) : lifetime.signal,
          })
        },
      }
    },
  }),
)

declare module '@deepseek-ai/cordis' {
  interface Context {
    readonly userCenterMail: InferService<typeof service>
  }
}

export default service
