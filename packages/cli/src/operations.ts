import semver from 'semver'
import manifest from '../package.json' with { type: 'json' }
import { order, servicePackages } from './catalog.js'
import { defaultEnvironment } from './environment.js'
import { installVersions, type InstallInteraction } from './install.js'
import { checkEnvironment, preflight, startService, type Report } from './lifecycle.js'
import { npmVersion, removeService, verifyRelease } from './packages.js'
import { assertOnline, operate, processes } from './pm2.js'
import { currentDeployment, installed, saveInstalled, selected, type Service } from './state.js'

export interface Interaction extends InstallInteraction {
  choose(names: string[]): Promise<string[]>
}

export async function changeVersions(
  options: { spec?: string; update?: boolean; check?: boolean; start?: boolean; envFile?: string },
  ui: Interaction,
) {
  const items = installed()
  const known = new Set(items.map(s => s.name))
  const candidates = servicePackages.filter(name => !known.has(name))
  const specs = options.spec
    ? [options.spec]
    : options.update
      ? [...known]
      : candidates.length
        ? await ui.choose(candidates)
        : []
  if (!specs.length) return ui.report('没有待处理的服务')
  const result = await installVersions(items, specs, options, ui)
  if (!result) return
  const { items: next, targets, upgrading } = result
  if (options.start) await activate(next, targets, upgrading ? 'restart' : 'start', options.envFile, ui.report)
  else if (upgrading) ui.report('运行中的服务继续使用原版本。执行 9z restart 切换，验收后执行 9z deploy complete。')
}

export async function uninstall(name: string, ui: Interaction) {
  const items = installed()
  selected(items, name)
  const remaining = items.filter(s => s.name !== name)
  if (!(await ui.confirm(`确认停止并卸载 ${name}？`))) return ui.report('已取消卸载')
  const retained = currentDeployment()?.services.some(s => s.name === name)
  const active = (await processes()).get(name)
  if (active) await operate(active, 'delete')
  saveInstalled(remaining)
  if (!retained) await removeService(name)
  ui.report(`已卸载 ${name}`)
}

export async function start(name: string | undefined, restart: boolean, envFile: string | undefined, report: Report) {
  const items = installed()
  const mode = !restart ? 'start' : name ? 'restart' : 'restart-online'
  await activate(items, selected(items, name), mode, envFile, report)
}

async function activate(
  items: Service[],
  targets: Service[],
  mode: 'start' | 'restart' | 'restart-online',
  envFile: string | undefined,
  report: Report,
) {
  if (!targets.length) return report('没有待启动的服务')
  const active = await processes(targets)
  if (mode === 'restart-online') {
    const running = targets.filter(s => active.get(s.name)?.state === 'online')
    if (!running.length) return report('没有待启动的服务')
    const changed = running.filter(s => active.get(s.name)?.version !== s.version)
    targets = changed.length ? changed : running
  }
  const plan = order(targets).map(item => ({ item, target: envFile ? { ...item, envFile } : item }))
  await preflight(plan.map(step => step.target))
  for (const { item, target } of plan) {
    await startService(target, active.get(item.name), mode !== 'start', report)
    if (item.envFile === target.envFile) continue
    item.envFile = target.envFile
    saveInstalled(items)
  }
}

export async function status(name?: string) {
  const items = selected(installed(), name)
  if (!items.length) return []
  const active = await processes()
  return items.map(item => ({ item, proc: active.get(item.name) }))
}

export async function doctor(envFile?: string) {
  const items = installed()
  const files = new Set(envFile ? [envFile] : items.map(s => s.envFile))
  if (!files.size) files.add(defaultEnvironment)
  const results: { name: string; result: string; ok: boolean }[] = []
  async function check(name: string, work: () => Promise<string>) {
    try {
      results.push({ name, result: await work(), ok: true })
    } catch (error) {
      results.push({ name, result: error instanceof Error ? error.message : String(error), ok: false })
    }
  }
  await check('Node.js', async () => {
    if (!semver.satisfies(process.version, manifest.engines.node)) throw new Error(`需要 Node ${manifest.engines.node}`)
    return process.version
  })
  await check('npm', npmVersion)
  let active: Awaited<ReturnType<typeof processes>> | undefined
  await check('PM2', async () => {
    active = await processes()
    return `${active.size} 个受管进程`
  })
  for (const file of files)
    await check(file, async () => {
      await checkEnvironment(file)
      return '环境文件可用'
    })
  for (const service of items)
    await check(service.name, async () => {
      await verifyRelease(service)
      const proc = active?.get(service.name)
      if (proc?.state === 'online') assertOnline(service, proc)
      else if (proc && proc.state !== 'stopped') throw new Error(proc.state)
      return `${service.version} · ${proc?.state ?? (active ? '未启动' : '进程状态未知')}`
    })
  return results
}
