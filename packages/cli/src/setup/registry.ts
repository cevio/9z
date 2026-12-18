import { parseEnv } from 'node:util'
import { updateEnvironment } from '../environment.js'
import { endpoint, previewRow, readText, type SetupMode } from '@9z/setup-shared'

export async function configureRegistry(path: string, mode: SetupMode) {
  const source = readText(path, mode)
  if (source === undefined) return
  const env = parseEnv(source)
  const { host, port } = await endpoint('注册中心', env.REGISTRY_HOST, env.REGISTRY_PORT, 9900)
  const values = { REGISTRY_HOST: host, REGISTRY_PORT: String(port) }
  const content = updateEnvironment(source, values)
  if (source !== content)
    return { path, content, rows: Object.entries(values).map(([key, value]) => previewRow(key, env[key], value)) }
}
