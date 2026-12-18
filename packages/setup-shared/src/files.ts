import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { basename, dirname, join, relative } from 'node:path'

export type SetupMode = 'init' | 'edit'

// Missing destinations can still share a directory through a symlink.
function location(path: string) {
  let parent = path
  while (!existsSync(parent) && dirname(parent) !== parent) parent = dirname(parent)
  return { parent, stat: statSync(parent), rest: relative(parent, path) }
}

export function samePath(left: string, right: string): boolean {
  if (left === right) return true
  const a = location(left)
  const b = location(right)
  if (a.stat.dev !== b.stat.dev || a.stat.ino !== b.stat.ino) return false
  if (a.rest === b.rest) return true
  if (a.rest.toLowerCase() !== b.rest.toLowerCase()) return false

  // Check the existing directory's spelling without creating a probe file.
  const name = basename(b.parent)
  const alias = name === name.toUpperCase() ? name.toLowerCase() : name.toUpperCase()
  return name !== alias && samePath(b.parent, join(dirname(b.parent), alias))
}

export function readText(path: string, mode: SetupMode) {
  if (mode === 'init') {
    const current = statSync(path, { throwIfNoEntry: false })
    if (!current) return ''
    if (!current.isFile()) throw new Error(`配置路径不是文件 ${path}`)
    return undefined
  }
  try {
    return readFileSync(path, 'utf8')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return ''
    throw error
  }
}

export function writeAtomic(path: string, content: string) {
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 })
  const temp = `${path}.${randomUUID()}`
  try {
    writeFileSync(temp, content, { mode: 0o600, flag: 'wx', flush: true })
    renameSync(temp, path)
  } finally {
    rmSync(temp, { force: true })
  }
}
