import { execFile, spawn } from 'node:child_process'
import { once } from 'node:events'
import { setTimeout as wait } from 'node:timers/promises'
import { promisify } from 'node:util'
import { z } from 'zod'
import { entry, packageName, releaseDir, version, type Service } from './state.js'

const run = promisify(execFile)
const namespace = '9z'
const record = z.object({
  pm_id: z.int().nonnegative(),
  name: packageName,
  pid: z.int().nonnegative(),
  pm2_env: z.object({
    status: z.string(),
    version: z.string().optional(),
    pm_exec_path: z.string(),
    pm_cwd: z.string(),
    pm_uptime: z.number().optional(),
    NINEZ_VERSION: version,
    args: z.tuple([z.literal('--env-file'), z.string()]),
  }),
})
export type Process = ReturnType<typeof owned>
function owned(input: unknown) {
  const { name, pm_id: id, pid, pm2_env: env } = record.parse(input)
  const service = { name, version: env.NINEZ_VERSION, envFile: env.args[1] }
  if (entry(service) !== env.pm_exec_path || releaseDir(service) !== env.pm_cwd)
    throw new Error(`PM2 进程路径不属于本站 ${name}`)
  return {
    ...service,
    id,
    pid,
    pm2Version: env.version,
    state: env.status,
    since: env.pm_uptime,
  }
}
async function pm(args: string[], extra?: NodeJS.ProcessEnv) {
  // Limit the environment saved by PM2. Registry settings are loaded by Ainess from the selected file.
  const { PATH, HOME, PM2_HOME, LANG, TMPDIR } = process.env
  return (
    await run('pm2', args, {
      env: { PATH, HOME, PM2_HOME, LANG, TMPDIR, ...extra },
      timeout: 100000,
      maxBuffer: 16 * 1024 * 1024,
    })
  ).stdout
}
export async function processes(starting: Service[] = []) {
  const entries: unknown = JSON.parse(await pm(['jlist', '--silent']))
  if (!Array.isArray(entries)) throw new Error('无法识别 PM2 进程清单')
  const result = new Map<string, Process>()
  for (const item of entries) {
    if (item?.pm2_env?.namespace !== namespace) {
      // PM2 can restart a stopped process by name and script path across namespaces.
      if (starting.some(s => s.name === item?.name && entry(s) === item.pm2_env?.pm_exec_path))
        throw new Error(`其他 PM2 命名空间已占用服务入口 ${item.name}`)
      continue
    }
    const proc = owned(item)
    if (result.has(proc.name)) throw new Error(`PM2 服务重复 ${proc.name}`)
    result.set(proc.name, proc)
  }
  return result
}
export async function launch(service: Service) {
  // PM2 reads its version column from the nearest package.json above this script.
  await pm(
    [
      'start',
      entry(service),
      '--cwd',
      releaseDir(service),
      '--name',
      service.name,
      '--namespace',
      namespace,
      '--interpreter',
      process.execPath,
      '--node-args=--',
      '--kill-timeout',
      '60000',
      '--',
      '--env-file',
      service.envFile,
    ],
    { NINEZ_VERSION: service.version },
  )
  const current = (await processes()).get(service.name)
  if (!current) throw new Error(`PM2 未加载指定服务 ${service.name}`)
  try {
    // A service bin is a foreground process. PM2 online alone does not prove application readiness.
    await wait(1000)
    const running = (await processes()).get(service.name)
    assertOnline(service, running)
    if (running?.pid !== current.pid) throw new Error(`启动期间进程已退出 ${service.name}`)
  } catch (error) {
    await operate(current, 'stop')
    throw error
  }
}
export function assertOnline(service: Service, proc?: Process) {
  if (proc?.state !== 'online' || proc.pid <= 0) throw new Error(`进程未运行 ${service.name}`)
  if (proc.pm2Version !== proc.version)
    throw new Error(`PM2 版本不匹配 ${service.name}，期望 ${proc.version}，实际 ${proc.pm2Version ?? 'N/A'}`)
  if (proc.version !== service.version || proc.envFile !== service.envFile)
    throw new Error(`版本或环境文件尚未切换 ${service.name}`)
}
export async function operate(proc: Process, action: 'stop' | 'delete' | 'logs') {
  const args = [action, String(proc.id)]
  if (action === 'logs') {
    const [code] = await once(spawn('pm2', args, { stdio: 'inherit' }), 'exit')
    if (code) throw new Error('PM2 日志读取失败')
  } else await pm(args)
}
