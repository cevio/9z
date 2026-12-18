import { order } from './catalog.js'
import { preflight, startService, type Report } from './lifecycle.js'
import { removeService } from './packages.js'
import { assertOnline, operate, processes } from './pm2.js'
import {
  currentDeployment,
  finishDeployment,
  prepareDeployment,
  installed,
  saveInstalled,
  type Deployment,
  type Service,
} from './state.js'

async function managed(items: Service[], starting: Service[] = []) {
  const active = await processes(starting)
  for (const name of active.keys())
    if (!items.some(s => s.name === name)) throw new Error(`存在未记录的受管服务 ${name}`)
  return active
}

async function inspect(plan: Service[], point?: Deployment) {
  const active = await managed(plan)
  const services: Deployment['services'] = []
  for (const item of plan) {
    const proc = active.get(item.name)
    const state = proc?.state ?? 'absent'
    if (state !== 'online' && state !== 'stopped' && state !== 'absent')
      throw new Error(`${item.name} 进程异常 ${state}`)
    const required = point?.services.some(s => s.name === item.name && s.state === 'online')
    if (state === 'online' || required) assertOnline(item, proc)
    services.push({ ...item, state })
  }
  return services
}

export async function createSnapshotIfAbsent(items: Service[]) {
  if (currentDeployment()) return
  if (!items.length) throw new Error('尚未安装服务')
  const plan = order(items)
  await preflight(plan)
  return prepareDeployment(await inspect(plan))
}

export async function closeDeployment(rollback: boolean, report: Report) {
  const point = currentDeployment()
  if (!point) throw new Error('没有活动的回滚点')
  const now = installed()
  if (rollback) {
    const original = point.services.map(({ name, version, envFile }) => ({ name, version, envFile }))
    // The whole rollback must be possible locally before stopping the first service.
    await preflight(original)
    const online = point.services.filter(s => s.state === 'online')
    const active = await managed([...now, ...original], online)
    for (const proc of order([...active.values()]).reverse()) {
      const before = point.services.find(s => s.name === proc.name)
      if (!before || before.state === 'absent' || proc.version !== before.version || proc.envFile !== before.envFile) {
        await operate(proc, 'delete')
        active.delete(proc.name)
      } else if (before.state === 'stopped' && proc.state !== 'stopped') await operate(proc, 'stop')
    }
    for (const item of online) await startService(item, active.get(item.name), false, report)
    await inspect(original, point)
    saveInstalled(original)
  } else {
    await preflight(now)
    await inspect(now, point)
  }
  finishDeployment()
  report((rollback ? '已回滚 ' : '已完成 ') + point.id)
  if (!rollback) {
    for (const { name } of point.services) {
      if (!now.some(s => s.name === name)) await removeService(name)
    }
  }
}
