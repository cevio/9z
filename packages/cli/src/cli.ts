#!/usr/bin/env -S node --
import { resolve } from 'node:path'
import { styleText } from 'node:util'
import { table } from '@9z/setup-shared'
import { Command } from 'commander'
import { ZodError } from 'zod'
import manifest from '../package.json' with { type: 'json' }
import { closeDeployment, createSnapshotIfAbsent } from './deploy.js'
import { stopServices } from './lifecycle.js'
import { changeVersions, doctor, start, status, uninstall } from './operations.js'
import { operate, processes } from './pm2.js'
import { setup } from './setup/index.js'
import { currentDeployment, installed, packageName } from './state.js'
import { renderStatus, terminal } from './terminal.js'

const program = new Command('9z')
  .version(manifest.version)
  .description('9z · 服务安装、进程管理与版本回滚')
  .showHelpAfterError()
  .option('--env-file <path>', 'Ainess 环境文件，相对于当前工作目录', s => resolve(s))
const parse = (s: string) => packageName.parse(s)
const envFile = () => program.opts().envFile
const { report } = terminal
program
  .command('setup')
  .argument('[package]', '安装缺失服务并编辑其配置，使用完整包名', parse)
  .description('一键初始化站点或更新全局与服务配置')
  .action(name => setup(name, envFile()))
program
  .command('install [package]')
  .description('选择服务或指定 @9z/name-server[@version] 安装')
  .option('--start', '安装后启动')
  .action((spec, options) => changeVersions({ spec, start: options.start, envFile: envFile() }, terminal))
program
  .command('uninstall')
  .argument('<package>', '服务包名', parse)
  .description('停止并卸载服务')
  .action(name => uninstall(name, terminal))
for (const [action, description] of [
  ['start', '启动已安装的服务'],
  ['stop', '停止服务并保留 PM2 记录'],
  ['restart', '重启运行中的服务，切换更新版本'],
]) {
  program
    .command(action)
    .argument('[package]', '服务包名', parse)
    .description(description)
    .action(name =>
      action === 'stop'
        ? stopServices(installed(), name, report)
        : start(name, action === 'restart', envFile(), report),
    )
}
program
  .command('status')
  .argument('[package]', '服务包名', parse)
  .description('查看安装版本与 PM2 状态')
  .action(async name => renderStatus(await status(name)))
program
  .command('logs')
  .argument('<package>', '服务包名', parse)
  .description('跟踪服务日志')
  .action(async name => {
    const proc = (await processes()).get(name)
    if (!proc) throw new Error(`PM2 未托管 ${name}`)
    await operate(proc, 'logs')
  })
program
  .command('doctor')
  .description('检查本机环境、PM2 及已安装产物')
  .action(async () => {
    const results = await doctor(envFile())
    table(
      ['检查项', '状态', '详情'],
      results.map(r => [r.name, r.ok ? '通过' : '失败', r.result]),
    )
    if (results.some(r => !r.ok)) process.exitCode = 1
  })
program
  .command('update')
  .description('检查更新并准备新版本，保留当前进程')
  .option('--check', '只显示更新计划')
  .action(options => changeVersions({ update: true, check: options.check }, terminal))
const deploy = program.command('deploy').description('管理本机部署回滚点')
deploy
  .command('start')
  .description('记录当前版本和运行状态')
  .action(async () => {
    const point = await createSnapshotIfAbsent(installed())
    if (!point) throw new Error('已存在回滚点，请先完成或回滚当前部署')
    report(`已创建回滚点 ${point.id}`)
  })
deploy
  .command('status')
  .description('比较回滚点与当前版本')
  .action(() => {
    const point = currentDeployment()
    if (!point) return report('没有活动的回滚点')
    report(`${point.createdAt} · ${point.id}`)
    const before = new Map(point.services.map(s => [s.name, s]))
    const after = new Map(installed().map(s => [s.name, s.version]))
    table(
      ['服务', '原版本', '原状态', '目标版本'],
      [...new Set([...before.keys(), ...after.keys()])].map(name => [
        name,
        before.get(name)?.version ?? '—',
        before.get(name)?.state ?? '—',
        after.get(name) ?? '—',
      ]),
    )
  })
deploy
  .command('complete')
  .description('验证服务并完成部署')
  .action(() => closeDeployment(false, report))
deploy
  .command('rollback')
  .description('恢复原版本和运行状态')
  .action(() => closeDeployment(true, report))
try {
  await program.parseAsync()
} catch (error) {
  const message =
    error instanceof ZodError
      ? error.issues.map(i => i.message).join('、')
      : error instanceof Error
        ? error.message
        : String(error)
  console.error(`${styleText('red', '×')} ${message}`)
  process.exitCode = 1
}
