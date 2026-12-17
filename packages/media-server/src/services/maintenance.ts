import type { Context } from '@deepseek-ai/cordis'
import type {} from '../models/maintenance.model.js'
export const maintenance = {
  name: 'media-maintenance',
  inject: [
    'models',
    'models.mediaMaintenance',
    'models.mediaMaintenance.maintain',
    'models.mediaMaintenance.sweep',
    'mediaStorage',
  ],
  apply(ctx: Context) {
    ctx.effect(() => {
      const storage = ctx.mediaStorage
      const { maintain, sweep } = ctx.models.mediaMaintenance
      const controller = new AbortController()
      const { signal } = controller
      function schedule(task: typeof maintain) {
        let active: Promise<void> | undefined
        let requested = false
        function run() {
          if (signal.aborted) return
          requested = true
          if (active) return
          active = (async () => {
            while (requested && !signal.aborted) {
              requested = false
              try {
                await task({}, { caller: null, signal })
              } catch (error) {
                if (!signal.aborted) storage.report(error)
              }
            }
          })().finally(() => {
            active = undefined
          })
        }
        return { run, drain: () => active }
      }
      const worker = schedule(maintain)
      const cleanup = schedule(sweep)
      storage.wake = worker.run
      const tick = () => {
        worker.run()
        cleanup.run()
      }
      tick()
      const timer = setInterval(tick, 60000)
      return async () => {
        clearInterval(timer)
        controller.abort()
        await Promise.all([worker.drain(), cleanup.drain()])
      }
    })
  },
}
