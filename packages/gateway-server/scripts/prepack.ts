import { randomUUID } from 'node:crypto'
import { mkdir, rename, rm, writeFile } from 'node:fs/promises'
import { relative, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { openRscArtifact } from '@ainess/rsc/artifact'
import { readRscMounts, rscMountsFile } from '../dist/views/rsc-mounts.js'

const npmignore = new URL('rsc/.npmignore', rscMountsFile)
const rscRoot = fileURLToPath(new URL('.', npmignore))
const rules = new Set(['*'])
const modules = new Set<string>()
const directories = new Set((await readRscMounts()).map(mount => mount.directory))
for (const directory of directories) {
  const { manifest } = await openRscArtifact(directory)
  if (modules.has(manifest.moduleId)) throw new TypeError(`Multiple packaged RSC builds for ${manifest.moduleId}`)
  modules.add(manifest.moduleId)

  const segments = relative(rscRoot, directory).split(sep)
  let prefix = ''
  for (const segment of segments) {
    prefix += `/${segment}`
    rules.add(`!${prefix}/`)
  }
  rules.add(`!${prefix}/**`)
}

const temporary = new URL(`.npmignore-${randomUUID()}.tmp`, npmignore)
await mkdir(rscRoot, { recursive: true })
try {
  await writeFile(temporary, `${[...rules].join('\n')}\n`, { flag: 'wx' })
  await rename(temporary, npmignore)
} finally {
  await rm(temporary, { force: true })
}
