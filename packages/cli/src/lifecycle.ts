import { access, constants, stat } from 'node:fs/promises'
import { order } from './catalog.js'
import { verifyRelease } from './packages.js'
import { assertOnline, launch, operate, processes, type Process } from './pm2.js'
import { selected, type Service } from './state.js'

export type Report = (message: string) => void

export async function checkEnvironment(file: string) {
  await access(file, constants.R_OK)
  if (!(await stat(file)).isFile()) throw new Error(`环境文件路径无效 ${file}`)
}

export async function preflight(items: Service[]) {
  for (const item of items) {
    await checkEnvironment(item.envFile)
    await verifyRelease(item)
  }
}

export async function startService(item: Service, active: Process | undefined, restart: boolean, report: Report) {
  if (active?.state === 'online' && !restart) {
    assertOnline(item, active)
    report(`${item.name} 正在运行`)
    return
  }
  report(`启动 ${item.name}@${item.version}`)
  if (active) await operate(active, 'delete')
  await launch(item)
  report(`${item.name} 已启动`)
}

export async function stopServices(services: Service[], name: string | undefined, report: Report) {
  const active = await processes()
  const targets = selected(services, name)
  const plan = order(targets).reverse()
  for (const service of plan) {
    const proc = active.get(service.name)
    if (proc && proc.state !== 'stopped') {
      await operate(proc, 'stop')
      report(`已停止 ${proc.name}`)
    }
  }
}
