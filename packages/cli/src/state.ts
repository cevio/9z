import { randomUUID } from 'node:crypto'
import { existsSync, readFileSync, rmSync } from 'node:fs'
import { homedir } from 'node:os'
import { isAbsolute, join } from 'node:path'
import { samePath, writeAtomic } from '@9z/setup-shared'
import semver from 'semver'
import { z } from 'zod'

export const packageName = z
  .string()
  .regex(/^@9z\/[a-z][a-z0-9-]*-server$/u, '请使用完整服务包名，例如 @9z/blog-server')
export const version = z.string().refine(v => semver.valid(v) === v, '请使用准确的 SemVer 版本')
const service = z.strictObject({ name: packageName, version, envFile: z.string().refine(isAbsolute) })
const unique = (items: Service[]) => new Set(items.map(item => item.name)).size === items.length
const inventory = z.array(service).refine(unique, '服务记录重复')
const deployment = z.strictObject({
  id: z.uuid(),
  createdAt: z.iso.datetime(),
  services: z
    .array(service.extend({ state: z.enum(['online', 'stopped', 'absent']) }))
    .min(1)
    .refine(unique),
})
export type Service = z.infer<typeof service>
export type Deployment = z.infer<typeof deployment>
export type Release = Pick<Service, 'name' | 'version'>
const root = join(homedir(), '.9z')
const file = join(root, 'services.json')
const snapshot = join(root, 'deploy', 'snapshot.json')
export function isStatePath(path: string) {
  return samePath(path, file) || samePath(path, snapshot)
}
export function serviceDir(name: string) {
  return join(root, 'services', name.slice(4))
}
export function releaseDir(release: Release) {
  return join(serviceDir(release.name), release.version)
}
export function packageDir(release: Release, dir = releaseDir(release)) {
  return join(dir, 'node_modules', release.name)
}
export function entry(release: Release) {
  return join(packageDir(release), 'dist', 'cli.js')
}
export function readJson(path: string): unknown {
  return JSON.parse(readFileSync(path, 'utf8'))
}
function save(path: string, value: unknown) {
  writeAtomic(path, `${JSON.stringify(value, null, 2)}\n`)
}
export function installed(): Service[] {
  return existsSync(file) ? inventory.parse(readJson(file)) : []
}
export function selected(services: Service[], name?: string) {
  if (!name) return services
  const service = services.find(s => s.name === name)
  if (!service) throw new Error(`尚未安装 ${name}`)
  return [service]
}
export function saveInstalled(items: Service[]) {
  save(file, inventory.parse(items))
}
export function currentDeployment() {
  return existsSync(snapshot) ? deployment.parse(readJson(snapshot)) : undefined
}
export function prepareDeployment(services: Deployment['services']) {
  const point = deployment.parse({ id: randomUUID(), createdAt: new Date().toISOString(), services })
  save(snapshot, point)
  return point
}
export function finishDeployment() {
  rmSync(snapshot)
}
