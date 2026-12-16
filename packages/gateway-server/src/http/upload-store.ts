import { randomUUID } from 'node:crypto'
import { rpcPayloadLimit } from '@ainess/rpc'
import { createReadStream, createWriteStream } from 'node:fs'
import { mkdir, mkdtemp, readdir, rename, rm } from 'node:fs/promises'
import type { IncomingMessage } from 'node:http'
import { isAbsolute, join } from 'node:path'
import { Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { Busboy, type BusboyInstance } from '@fastify/busboy'
import type { FieldValues, HomRequest, UploadRef } from '@9z/gateway-shared'
import { z } from 'zod'
import { checkContentLength, requireIdentityEncoding } from './body.js'
import { GatewayHttpError } from './http-error.js'

const maxInteger = z.number().int().min(1).max(2_147_483_647)
const mebibyte = 1024 * 1024
const minute = 60_000

export const uploadSettingsSchema = z.strictObject({
  uploadDirectory: z.string().refine(isAbsolute, 'Upload directory must be absolute'),
  uploadTtlMs: maxInteger.default(15 * minute),
  uploadReceiveTimeoutMs: maxInteger.default(5 * minute),
  maxUploadBytes: maxInteger.default(32 * mebibyte),
  maxUploadFileBytes: maxInteger.default(16 * mebibyte),
  maxUploadFiles: maxInteger.default(8),
  maxUploadFields: maxInteger.default(32),
  maxUploadFieldBytes: maxInteger.default(8 * 1024),
})

type UploadSettings = z.output<typeof uploadSettingsSchema>
type UploadContent = NonNullable<HomRequest['upload']>

interface StagedUpload {
  content: UploadContent
  input?: (signal: AbortSignal) => AsyncIterable<Uint8Array>
  discard?: () => Promise<void>
}

function openMultipartParser(contentType: string, settings: UploadSettings): BusboyInstance {
  try {
    return new Busboy({
      headers: { 'content-type': contentType },
      limits: {
        fileSize: settings.maxUploadFileBytes,
        files: settings.maxUploadFiles,
        fields: settings.maxUploadFields,
        fieldSize: settings.maxUploadFieldBytes,
        parts: settings.maxUploadFiles + settings.maxUploadFields,
      },
    })
  } catch (error) {
    throw new GatewayHttpError(400, 'Invalid multipart Content-Type', { cause: error })
  }
}

async function receiveMultipart(
  request: IncomingMessage,
  parser: BusboyInstance,
  scratch: string,
  limit: number,
  receiveSignal: AbortSignal,
): Promise<UploadContent> {
  const fields: FieldValues = Object.create(null)
  const files: UploadRef[] = []
  const writes: Promise<void>[] = []
  const diskLifetime = new AbortController()
  const diskSignal = AbortSignal.any([receiveSignal, diskLifetime.signal])
  let error: unknown
  let length = 0
  const meter = new Transform({
    transform(chunk: Buffer, _encoding, callback) {
      length += chunk.byteLength
      if (length <= limit) return callback(null, chunk)
      const failure = new GatewayHttpError(413, 'Upload request is too large')
      error ??= failure
      callback(failure)
    },
  })

  const fail = (failure: Error) => {
    error ??= failure
    meter.destroy(failure)
    diskLifetime.abort(failure)
  }

  parser.on('field', (name, value, nameTruncated, valueTruncated) => {
    if (nameTruncated || valueTruncated) return fail(new GatewayHttpError(413, 'Upload field is too large'))
    if (typeof name !== 'string') return fail(new GatewayHttpError(400, 'Upload field name is required'))
    fields[name] ??= []
    fields[name].push(value)
  })
  parser.on('file', (fieldName, body, originalName, _encoding, mediaType) => {
    if (diskSignal.aborted || typeof fieldName !== 'string') {
      body.resume()
      if (!diskSignal.aborted) fail(new GatewayHttpError(400, 'Upload file field name is required'))
      return
    }
    const fileName = String(files.length)
    const file = { fieldName, originalName: originalName ?? '', mediaType, sizeBytes: 0 }
    files.push(file)
    const destination = createWriteStream(join(scratch, fileName), { flags: 'wx', mode: 0o600 })
    body.once('limit', () => fail(new GatewayHttpError(413, 'Uploaded file is too large')))
    writes.push(
      pipeline(body, destination, { signal: diskSignal }).then(
        () => {
          file.sizeBytes = destination.bytesWritten
        },
        failure => {
          fail(failure)
        },
      ),
    )
  })
  parser.on('filesLimit', () => fail(new GatewayHttpError(413, 'Too many uploaded files')))
  parser.on('fieldsLimit', () => fail(new GatewayHttpError(413, 'Too many upload fields')))
  parser.on('partsLimit', () => fail(new GatewayHttpError(413, 'Too many upload parts')))

  // The pipeline owns the parser and meter. It can end early without destroying the HTTP response socket.
  const onRequestError = (failure: Error) => {
    meter.destroy(failure)
  }
  request.once('error', onRequestError)
  try {
    const read = pipeline(meter, parser, { signal: receiveSignal })
    request.pipe(meter)
    await read
  } catch (failure) {
    error ??= receiveSignal.aborted
      ? receiveSignal.reason
      : new GatewayHttpError(400, 'Invalid multipart request', {
          cause: failure,
        })
    diskLifetime.abort(error)
  } finally {
    request.unpipe(meter)
    request.off('error', onRequestError)
    await Promise.all(writes)
  }
  if (error !== undefined) throw error
  receiveSignal.throwIfAborted()
  return { files, fields }
}

export async function createUploadStore(settings: UploadSettings, report: (error: unknown) => void) {
  const { uploadDirectory: root, uploadReceiveTimeoutMs, uploadTtlMs } = settings
  await mkdir(root, { mode: 0o700, recursive: true })

  const lifetime = new AbortController()
  const active = new Set<string>()
  const receives = new Set<Promise<StagedUpload>>()
  let sweeping: Promise<void> | undefined
  async function purgeExpired() {
    const now = Date.now()
    for (const entry of await readdir(root, { withFileTypes: true })) {
      if (!entry.isDirectory() || active.has(entry.name)) continue
      const expiry = /^(?:hom-(\d+)-[0-9a-f-]{36}|pending-hom-(\d+)-[a-zA-Z0-9]{6})$/.exec(entry.name)
      if (expiry && Number(expiry[1] ?? expiry[2]) <= now) {
        await rm(join(root, entry.name), { force: true, recursive: true }).catch(report)
      }
    }
  }

  function sweep() {
    sweeping ??= purgeExpired()
      .catch(report)
      .finally(() => {
        sweeping = undefined
      })
    return sweeping
  }
  await sweep()
  const wake = setInterval(sweep, Math.min(minute, Math.max(10, uploadTtlMs / 2))).unref()

  async function stage(request: IncomingMessage, contentType: string, caller?: AbortSignal): Promise<StagedUpload> {
    const timeout = AbortSignal.timeout(uploadReceiveTimeoutMs)
    const signals = [timeout, lifetime.signal]
    if (caller) signals.push(caller)
    const signal = AbortSignal.any(signals)
    signal.throwIfAborted()
    requireIdentityEncoding(request)
    checkContentLength(request, settings.maxUploadBytes)
    const parser = openMultipartParser(contentType, settings)
    // A crashed instance's incomplete upload can be removed after its receive deadline and cleanup grace period.
    let directory = await mkdtemp(join(root, `pending-hom-${Date.now() + uploadReceiveTimeoutMs + minute}-`))
    try {
      const content = await receiveMultipart(request, parser, directory, settings.maxUploadBytes, signal)
      if (content.files.length === 0) {
        await rm(directory, { force: true, recursive: true })
        return { content }
      }
      const folder = `hom-${Date.now() + uploadTtlMs}-${randomUUID()}`
      const destination = join(root, folder)
      await rename(directory, destination)
      directory = destination
      signal.throwIfAborted()
      active.add(folder)
      return {
        content,
        async *input(signal: AbortSignal) {
          for (let index = 0; index < content.files.length; index++) {
            signal.throwIfAborted()
            yield* createReadStream(join(destination, String(index)), { signal, highWaterMark: rpcPayloadLimit() })
          }
        },
        discard() {
          active.delete(folder)
          return rm(destination, { force: true, recursive: true })
        },
      }
    } catch (error) {
      await rm(directory, { force: true, recursive: true }).catch(report)
      if (timeout.aborted && signal.reason === timeout.reason) {
        throw new GatewayHttpError(408, 'Upload receive deadline exceeded', { cause: error })
      }
      throw error
    }
  }

  return {
    stage(request: IncomingMessage, contentType: string, signal?: AbortSignal): Promise<StagedUpload> {
      const receiving = stage(request, contentType, signal)
      receives.add(receiving)
      return receiving.finally(() => {
        receives.delete(receiving)
      })
    },
    async close() {
      lifetime.abort()
      clearInterval(wake)
      await Promise.allSettled(receives)
      await sweeping
    },
  }
}
