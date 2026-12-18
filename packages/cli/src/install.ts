import semver from 'semver'
import { order } from './catalog.js'
import { createSnapshotIfAbsent } from './deploy.js'
import { defaultEnvironment } from './environment.js'
import type { Report } from './lifecycle.js'
import { installRelease, resolveTarget } from './packages.js'
import { installed, saveInstalled, type Service } from './state.js'

type Plan = Service & { previous?: string }

export interface InstallInteraction {
  report: Report
  confirm(message: string): Promise<boolean>
  plan(changes: Plan[]): void
}

export async function installVersions(
  items: Service[],
  specs: readonly string[],
  options: { envFile?: string; check?: boolean; missingOnly?: boolean },
  ui: InstallInteraction,
) {
  const known = new Map(items.map(s => [s.name, s]))
  const plan: Plan[] = []
  for (const spec of specs) {
    if (options.missingOnly && known.has(spec)) continue
    const target = await resolveTarget(spec)
    const previous = known.get(target.name)
    if (previous && semver.lt(target.version, previous.version)) throw new Error('降级请使用 deploy rollback')
    plan.push({
      ...target,
      previous: previous?.version,
      envFile: options.envFile ?? previous?.envFile ?? defaultEnvironment,
    })
  }
  if (plan.length) ui.plan(plan)
  if (options.check) return
  const changes = plan.filter(s => s.previous !== s.version)
  const upgrading = changes.some(s => s.previous)
  if (changes.length) {
    if (!(await ui.confirm('确认安装上述版本？'))) {
      ui.report('已取消安装')
      return
    }
    for (const { name, version, envFile } of changes) {
      ui.report(`安装并校验 ${name}@${version}`)
      await installRelease({ name, version })
      known.set(name, { name, version, envFile })
      // Initial setup can resume after an interruption. An upgrade commits the entire plan together.
      if (options.missingOnly) saveInstalled(order([...known.values()]))
    }
    if (upgrading) {
      const point = await createSnapshotIfAbsent(items)
      if (point) ui.report(`已创建回滚点 ${point.id}`)
    }
    items = order([...known.values()])
    if (!options.missingOnly) saveInstalled(items)
  }
  return { items, upgrading, targets: items.filter(s => plan.some(change => change.name === s.name)) }
}

export async function ensureInstalled(names: readonly string[], envFile: string, ui: InstallInteraction) {
  const result = await installVersions(installed(), names, { missingOnly: true, envFile }, ui)
  return result?.items
}
