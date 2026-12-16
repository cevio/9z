import { setTimeout as wait } from 'node:timers/promises'
import { defineService, type InferService } from '@ainess/framework'
import type {} from '@ainess/typeorm'
import pg from 'pg'

const changes = defineService('configChanges', {
  inject: ['typeorm'],
  setup(ctx) {
    const options = ctx.typeorm.options as Extract<import('typeorm').DataSourceOptions, { type: 'postgres' }>
    if (options.type !== 'postgres') throw new TypeError('Settings require PostgreSQL')
    const listeners = new Set<(id?: string) => void>()
    function notify(id?: string) {
      for (const listener of listeners) listener(id)
    }
    ctx.effect(() => {
      const lifetime = new AbortController()
      const signal = lifetime.signal
      async function listen() {
        let delay = 100
        while (!signal.aborted) {
          const client = new pg.Client({
            host: options.host,
            port: options.port,
            user: options.username,
            password: options.password,
            database: options.database,
            connectionString: options.url,
            ssl: options.ssl,
            ...options.extra,
            application_name: `9z-configs-${options.schema ?? 'public'}`,
            connectionTimeoutMillis: 5000,
            keepAlive: true,
          })
          let ended!: () => void
          const closed = new Promise<void>(resolve => {
            ended = resolve
          })
          client.on('error', ended)
          client.once('end', ended)
          signal.addEventListener('abort', ended, { once: true })
          try {
            await client.connect()
            client.on('notification', event => notify(event.payload?.split(':', 1)[0]))
            await client.query('LISTEN business_configs')
            // Reconcile writes committed before LISTEN or during a disconnected interval.
            notify()
            delay = 100
            await closed
          } catch (error) {
            if (!signal.aborted) ctx.logger.warn('Configuration listener disconnected', error)
          } finally {
            signal.removeEventListener('abort', ended)
            await client.end()
          }
          if (signal.aborted) return
          await wait(delay, undefined, { signal })
          delay = Math.min(5000, delay * 2)
        }
      }
      const task = listen().catch(error => {
        if (!signal.aborted) ctx.logger.error(error)
      })
      return async () => {
        lifetime.abort()
        await task
      }
    })
    return {
      async *watch(id: string, signal: AbortSignal) {
        let dirty = true
        let wake: (() => void) | undefined
        function mark(changed?: string) {
          if (changed !== undefined && changed !== id) return
          dirty = true
          wake?.()
        }
        const stop = () => wake?.()
        listeners.add(mark)
        signal.addEventListener('abort', stop, { once: true })
        try {
          while (!signal.aborted) {
            if (!dirty) {
              await new Promise<void>(resolve => {
                const timer = setTimeout(resolve, 10000)
                wake = () => {
                  clearTimeout(timer)
                  resolve()
                }
              })
              wake = undefined
            }
            if (signal.aborted) return
            const refresh = dirty
            dirty = false
            yield refresh
          }
        } finally {
          listeners.delete(mark)
          signal.removeEventListener('abort', stop)
        }
      },
    }
  },
})
declare module '@deepseek-ai/cordis' {
  interface Context {
    readonly configChanges: InferService<typeof changes>
  }
}
export default changes
