import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { fileURLToPath } from 'node:url'
import type { RpcAddress } from '@ainess/registry-client'

const gatewaySource = `
import { createGatewayApp } from '@9z/gateway-server'
const [host, port] = process.argv.slice(1)
const gateway = await createGatewayApp({ host, port: Number(port) }).start()
process.send(gateway.ctx.http.address().port)
process.once('SIGTERM', async () => {
  await gateway.stop()
  process.disconnect()
})
`

export async function startTestGateway(registry: RpcAddress, cleanup: AsyncDisposableStack, directory: string) {
  const child = spawn(
    process.execPath,
    ['--input-type=module', '-e', gatewaySource, registry.host, String(registry.port)],
    {
      env: { ...process.env, HOME: directory },
      cwd: fileURLToPath(new URL('../', import.meta.url)),
      stdio: ['ignore', 'inherit', 'inherit', 'ipc'],
    },
  )
  cleanup.defer(async () => {
    if (child.exitCode !== null || child.signalCode !== null || !child.pid) return
    const exited = once(child, 'exit')
    child.kill('SIGTERM')
    await exited
  })
  const signal = AbortSignal.timeout(10_000)
  const [port] = await Promise.race([
    once(child, 'message', { signal }),
    once(child, 'exit', { signal }).then(([code]) => {
      throw new Error(`Test Gateway exited before listening: ${code}`)
    }),
  ])
  return `http://127.0.0.1:${port}`
}
