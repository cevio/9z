import { execFile } from 'node:child_process'
import { access, mkdir, mkdtemp, rename, rm } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { verifyRscArtifact } from '@ainess/rsc/artifact'
import { isRscIdentifier } from '@ainess/rsc/manifest'
import semver from 'semver'
import { z } from 'zod'
import { packageDir, packageName, readJson, releaseDir, serviceDir, version, type Release } from './state.js'

const run = promisify(execFile)
export async function npmVersion() {
  const { stdout } = await run('npm', ['--version'], { timeout: 10000 })
  return stdout.trim()
}
const manifest = z.object({
  name: packageName,
  version,
  bin: z.record(z.string(), z.string()),
  '9z': z.object({ setup: z.boolean().optional() }).optional(),
  engines: z.object({ node: z.string() }).optional(),
  files: z.array(z.string()).optional(),
})

export function parseSpec(spec: string) {
  const index = spec.indexOf('@', 1)
  return index < 0
    ? { name: packageName.parse(spec) }
    : { name: packageName.parse(spec.slice(0, index)), version: version.parse(spec.slice(index + 1)) }
}
export async function resolveTarget(spec: string): Promise<Release> {
  const requested = parseSpec(spec)
  if (requested.version) return { name: requested.name, version: requested.version }
  const { stdout } = await run('npm', ['view', `${requested.name}@latest`, 'version', '--json'], { timeout: 60000 })
  return { name: requested.name, version: version.parse(JSON.parse(stdout)) }
}

export function readManifest(release: Release, dir = releaseDir(release)) {
  const path = packageDir(release, dir)
  const data = manifest.parse(readJson(join(path, 'package.json')))
  if (data.name !== release.name || data.version !== release.version)
    throw new Error(`安装版本不匹配 ${release.name}@${release.version}`)
  const bin = data.bin[data.name.slice(4)]
  if (bin !== 'dist/cli.js' && bin !== './dist/cli.js') throw new Error(`服务 bin 无效 ${data.name}`)
  if (data.engines && !semver.satisfies(process.version, data.engines.node))
    throw new Error(`${data.name} 需要 Node ${data.engines.node}`)
  return data
}

export async function verifyRelease(release: Release, dir = releaseDir(release)) {
  const dist = join(packageDir(release, dir), 'dist')
  const data = readManifest(release, dir)
  await Promise.all(['cli.js', 'ainess.config.js'].map(file => access(join(dist, file))))
  await run('npm', ['ls', '--omit=dev', '--all', '--silent', '--offline'], {
    cwd: dir,
    timeout: 60000,
    maxBuffer: 8 * 1024 * 1024,
  })
  for (const file of ['rsc-publication.json', 'home-publication.json']) {
    const publication = join(dist, file)
    if (!data.files?.includes(`dist/${file}`) && !existsSync(publication)) continue
    const { directory, service } = z
      .object({
        directory: z.string().refine(path => path.startsWith('rsc/') && isRscIdentifier(path.slice(4))),
        service: z.string(),
      })
      .parse(readJson(publication))
    const { moduleId, buildId } = await verifyRscArtifact(join(dist, directory))
    if (service !== moduleId || directory !== `rsc/${buildId}`) throw new Error(`RSC 发布清单不匹配 ${release.name}`)
  }
}

export async function installRelease(release: Release) {
  const dest = releaseDir(release)
  if (existsSync(dest)) {
    await verifyRelease(release)
    return
  }
  const parent = serviceDir(release.name)
  await mkdir(parent, { recursive: true, mode: 0o700 })
  const dir = await mkdtemp(join(parent, '.install-'))
  try {
    await run(
      'npm',
      [
        'install',
        '--prefix',
        dir,
        '--omit=dev',
        '--ignore-scripts',
        '--no-fund',
        '--no-audit',
        '--save-exact',
        `${release.name}@${release.version}`,
      ],
      { timeout: 600000 },
    )
    await verifyRelease(release, dir)
    await rename(dir, dest)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

export function removeService(name: string) {
  return rm(serviceDir(name), { recursive: true, force: true })
}
