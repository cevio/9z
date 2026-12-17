import { mkdir, realpath, readFile, writeFile } from 'node:fs/promises'
import { join, isAbsolute } from 'node:path'
import { randomUUID } from 'node:crypto'
import { readConfigValue, subscribeConfig } from '@ainess/config-center-client'
import { defineService, type InferService } from '@ainess/framework'
import { z } from 'zod'
import { media } from '../protocol/routes.js'
import { probe } from './files.js'
import { Volume } from '../entities/media.js'

const path = ['storageRoot']
const storage = defineService(
  'mediaStorage',
  subscribeConfig({
    subscriptions: [{ namespace: media, paths: [path] }],
    inject: ['typeorm'],
    parse: snapshot =>
      z
        .string()
        .refine(isAbsolute)
        .parse(readConfigValue(snapshot, media, path)),
    async setup(ctx, { config }) {
      const runner = ctx.typeorm.createQueryRunner()
      const schema = ctx.typeorm.getMetadata(Volume).tablePath
      const key = `media:${schema}`
      const lifetime = new AbortController()
      ctx.effect(() => async () => {
        lifetime.abort()
        try {
          if (!runner.isReleased) await runner.query('SELECT pg_advisory_unlock(hashtextextended($1,0))', [key])
        } finally {
          if (!runner.isReleased) await runner.release()
        }
      })
      const [lock] = await runner.query('SELECT pg_try_advisory_lock(hashtextextended($1,0)) AS held', [key])
      if (!lock.held) throw new Error('Media storage already in use')
      await mkdir(config.initial, { recursive: true, mode: 0o700 })
      const root = await realpath(config.initial)
      const marker = join(root, '.storage-id')
      const volume = await runner.manager.findOneBy(Volume, { id: 1 })
      if (volume) {
        if (volume.root !== root || (await readFile(marker, 'utf8')) !== volume.token)
          throw new Error('Media storage mismatch')
      } else {
        const token = randomUUID()
        await writeFile(marker, token, { flag: 'wx', mode: 0o600 })
        await runner.manager.insert(Volume, { id: 1, root, token })
      }
      await mkdir(join(root, '.staging'), { recursive: true, mode: 0o700 })
      return {
        root,
        ...(await probe()),
        lifetime: lifetime.signal,
        report: (error: unknown) => ctx.logger.error(error),
        wake: () => {},
        workers: new Map<string, { controller: AbortController; done: Promise<void> }>(),
      }
    },
  }),
)
declare module '@deepseek-ai/cordis' {
  interface Context {
    readonly mediaStorage: InferService<typeof storage>
  }
}
export default storage
