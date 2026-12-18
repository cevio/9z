import { spawnSync } from 'node:child_process'
import { checkbox, select, Separator } from '@inquirer/prompts'
import { confirmAndSave, isYamlPath, prepareYaml, report, type SetupMode } from '@9z/setup-shared'
import { servicePackages } from '../catalog.js'
import { defaultEnvironment } from '../environment.js'
import { ensureInstalled } from '../install.js'
import { readManifest } from '../packages.js'
import { entry, installed, isStatePath, selected, type Service } from '../state.js'
import { terminal } from '../terminal.js'
import { configureRedis } from './redis.js'
import { configureRegistry } from './registry.js'
import { configureTypeorm } from './typeorm.js'

function supportsSetup(service: Service) {
  return readManifest(service)['9z']?.setup === true
}

function runSetup(service: Service, mode: SetupMode) {
  report(`${service.name}@${service.version}`)
  const args = ['--', entry(service), 'setup']
  if (mode === 'init') args.push('--init')
  const result = spawnSync(process.execPath, args, { stdio: 'inherit' })
  if (result.error) throw result.error
  if (result.status !== 0) process.exitCode = result.status ?? 1
  return result.status === 0
}

function checkRegistryPath(envFile: string) {
  if (isYamlPath(envFile)) throw new Error('环境文件不能覆盖配置中心的 YAML 配置')
  if (isStatePath(envFile)) throw new Error('环境文件不能覆盖服务安装清单或回滚点')
}

async function planSetup(envFile: string) {
  const mode = await select<SetupMode>({
    message: '9z 站点配置',
    choices: [
      { name: '一键初始化', value: 'init' },
      { name: '更新配置', value: 'edit' },
    ],
  })
  const groups = [
    { name: 'Registry  注册中心', value: 'registry', prepare: () => configureRegistry(envFile, mode) },
    {
      name: 'TypeORM   PostgreSQL 数据库',
      value: 'typeorm',
      prepare: () => prepareYaml('typeorm', configureTypeorm, mode),
    },
    { name: 'Redis     缓存与会话', value: 'redis', prepare: () => prepareYaml('redis', configureRedis, mode) },
  ]
  if (mode === 'init') {
    checkRegistryPath(envFile)
    const items = await ensureInstalled(servicePackages, envFile, terminal)
    if (!items) return
    return { mode, groups, services: items.filter(supportsSetup), total: items.length }
  }

  const services = installed().filter(supportsSetup)
  const choices = await checkbox({
    message: '请选择配置项（空格切换，回车确认）',
    required: true,
    choices: [
      new Separator('全局配置'),
      ...groups,
      ...(services.length ? [new Separator('服务配置')] : []),
      ...services.map(service => ({ name: service.name, value: service.name })),
    ],
  })
  if (choices.includes('registry')) checkRegistryPath(envFile)
  return {
    mode,
    groups: groups.filter(group => choices.includes(group.value)),
    services: services.filter(service => choices.includes(service.name)),
  }
}

export async function setup(name?: string, envFile = defaultEnvironment) {
  if (name) {
    const items = await ensureInstalled([name], envFile, terminal)
    if (!items) return
    const [service] = selected(items, name)
    if (!supportsSetup(service)) throw new Error(`${name} 不支持 setup 命令`)
    runSetup(service, 'edit')
    return
  }

  const plan = await planSetup(envFile)
  if (!plan) return
  if (plan.groups.length) {
    report('全局配置')
    const changes = []
    for (const group of plan.groups) {
      const change = await group.prepare()
      if (change) changes.push(change)
    }
    if (!(await confirmAndSave(changes))) return
  }
  for (const service of plan.services) {
    if (!runSetup(service, plan.mode)) return
  }
  if (plan.mode === 'init') {
    report(`初始化完成，已安装 ${plan.total} 个服务，已处理 ${plan.services.length} 个服务的专属配置`)
    report('可执行 9z start 启动全部服务')
  }
}
