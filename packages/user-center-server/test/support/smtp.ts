import { once } from 'node:events'
import { createServer, type Socket } from 'node:net'

export async function listenSmtp() {
  const host = '127.0.0.1'
  const messages: string[] = []
  const commands: string[] = []
  const clients = new Set<Socket>()
  const listener = createServer(socket => {
    clients.add(socket)
    socket.on('close', () => clients.delete(socket))
    socket.on('error', () => socket.destroy())
    let buffer = ''
    let body: string[] | undefined
    socket.setEncoding('utf8')
    socket.write('220 localhost SMTP ready\r\n')
    socket.on('data', (chunk: string) => {
      const lines = (buffer + chunk).split('\r\n')
      buffer = lines.pop() ?? ''
      for (const line of lines) {
        if (body) {
          if (line !== '.') {
            body.push(line)
            continue
          }
          messages.push(body.join('\r\n'))
          body = undefined
          socket.write('250 accepted\r\n')
          continue
        }

        if (/^AUTH\b/iu.test(line)) {
          commands.push('AUTH')
          socket.write('503 Authentication disabled\r\n')
          continue
        }

        commands.push(line)
        if (line === 'DATA') {
          body = []
          socket.write('354 End with a dot\r\n')
        } else if (line === 'QUIT') {
          socket.end('221 goodbye\r\n')
        } else if (line === 'STARTTLS') {
          socket.write('454 TLS unavailable\r\n')
        } else {
          socket.write('250 localhost\r\n')
        }
      }
    })
  })
  listener.listen(0, host)
  await once(listener, 'listening')
  const address = listener.address()
  if (!address || typeof address === 'string') throw new Error('SMTP recorder did not bind a TCP address')
  return {
    address: { host, port: address.port },
    commands,
    messages,
    async close() {
      for (const socket of clients) socket.destroy()
      await listener[Symbol.asyncDispose]()
    },
  }
}
