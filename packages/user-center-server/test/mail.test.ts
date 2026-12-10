import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { inspect } from 'node:util'
import { configCenter } from '@ainess/config-center-client'
import { ConfigCenterServer } from '@ainess/config-center-server'
import { defineApp, use } from '@ainess/framework'
import { registry } from '@ainess/registry-client'
import { RegistryServer } from '@ainess/registry-server'
import mailService from '../dist/services/mail.service.js'
import { listenSmtp } from './support/smtp.ts'

async function configureSmtp(cleanup: AsyncDisposableStack, smtp: object) {
  const directory = await mkdtemp(join(tmpdir(), '9z-user-center-mail-'))
  cleanup.defer(() => rm(directory, { recursive: true, force: true }))
  await writeFile(join(directory, 'user-center.config.yaml'), JSON.stringify({ smtp }))
  const server = await RegistryServer.listen({ host: '127.0.0.1', port: 0 })
  cleanup.defer(() => server.close())
  const center = await ConfigCenterServer.listen({ directory, registry: server.address, host: '127.0.0.1' })
  cleanup.defer(() => center.close())
  return defineApp({
    services: false,
    plugins: [use(registry, { address: server.address }), use(configCenter()), mailService],
  })
}

test('sends registration and reset codes through configured SMTP', { timeout: 10_000 }, async () => {
  await using cleanup = new AsyncDisposableStack()
  const smtp = await listenSmtp()
  cleanup.defer(() => smtp.close())
  const app = await configureSmtp(cleanup, {
    ...smtp.address,
    tls: 'none',
    from: { name: 'Personal Website', address: 'accounts@example.test' },
  })
  const running = await app.start()
  cleanup.defer(() => running.stop())
  await running.ctx.userCenterMail.sendCode('member@example.test', '123456', 'register')
  await running.ctx.userCenterMail.sendCode('member@example.test', '876543', 'reset')

  assert.equal(smtp.messages.length, 2)
  assert.ok(smtp.commands.includes('MAIL FROM:<accounts@example.test>'))
  assert.ok(smtp.commands.includes('RCPT TO:<member@example.test>'))
  assert.equal(
    smtp.commands.some(command => /^AUTH\b/u.test(command)),
    false,
  )
  for (const [i, subject, code] of [
    [0, '注册验证码', '123456'],
    [1, '找回密码验证码', '876543'],
  ] as const) {
    const [headers, body] = smtp.messages[i].split('\r\n\r\n', 2)
    assert.ok(headers.includes('From: Personal Website <accounts@example.test>'))
    const encoded = Buffer.from(subject).toString('base64')
    assert.ok(headers.includes(`Subject: =?UTF-8?B?${encoded}?=`))
    const text = headers.includes('Content-Transfer-Encoding: base64') ? Buffer.from(body, 'base64').toString() : body
    assert.ok(text.includes(code))
  }
})

test('rejects incomplete SMTP credentials before publishing the mail service', { timeout: 10_000 }, async () => {
  await using cleanup = new AsyncDisposableStack()
  const app = await configureSmtp(cleanup, {
    host: '127.0.0.1',
    port: 587,
    tls: 'starttls',
    from: { name: 'Personal Website', address: 'accounts@example.test' },
    username: 'accounts',
  })
  await assert.rejects(
    () => app.start(),
    error => /SMTP username and password must be configured together/u.test(inspect(error)),
  )
})

test('STARTTLS mode requires an upgrade before mailing', { timeout: 10_000 }, async () => {
  await using cleanup = new AsyncDisposableStack()
  const smtp = await listenSmtp()
  cleanup.defer(() => smtp.close())
  const app = await configureSmtp(cleanup, {
    ...smtp.address,
    tls: 'starttls',
    from: { name: 'Personal Website', address: 'accounts@example.test' },
  })
  const running = await app.start()
  cleanup.defer(() => running.stop())
  await assert.rejects(() => running.ctx.userCenterMail.sendCode('member@example.test', '123456', 'register'), {
    code: 'ETLS',
  })
  assert.ok(smtp.commands.includes('STARTTLS'))
  assert.equal(
    smtp.commands.some(command => /^(AUTH|MAIL)\b/u.test(command)),
    false,
  )
})

for (const source of ['request cancellation', 'User Center shutdown'] as const) {
  test(`${source} cancels an SMTP send waiting for the server greeting`, { timeout: 10_000 }, async () => {
    await using cleanup = new AsyncDisposableStack()
    const host = '127.0.0.1'
    const smtp = createServer()
    smtp.listen(0, host)
    await once(smtp, 'listening')
    cleanup.defer(() => new Promise<void>(resolve => smtp.close(() => resolve())))
    const address = smtp.address()
    assert.ok(address && typeof address === 'object')
    const app = await configureSmtp(cleanup, {
      host,
      port: address.port,
      tls: 'none',
      from: { address: 'accounts@example.test' },
    })
    const running = await app.start()
    cleanup.defer(() => running.stop())
    const accepted = once(smtp, 'connection')
    const request = new AbortController()
    const result = running.ctx.userCenterMail
      .sendCode('member@example.test', '123456', 'register', request.signal)
      .then(
        () => 'sent',
        (error: NodeJS.ErrnoException) => error.code,
      )
    const [socket] = await accepted
    cleanup.defer(async () => {
      socket.destroy()
      await result
    })
    const closed = once(socket, 'close', { signal: AbortSignal.timeout(1_500) }).then(
      () => true,
      () => false,
    )

    if (source === 'request cancellation') request.abort()
    else await running.stop()
    assert.equal(await closed, true, 'SMTP socket must close promptly')
    assert.equal(await result, 'EABORT')
  })
}
