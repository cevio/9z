import { confirm, report, table } from '@9z/setup-shared'
import { styleText } from 'node:util'
import { checkbox } from '@inquirer/prompts'
import type { Interaction, status } from './operations.js'

export const terminal: Interaction = {
  report,
  confirm,
  choose(names) {
    return checkbox({ message: '选择要安装的服务', choices: names, required: true })
  },
  plan(items) {
    table(
      ['服务', '已安装', '目标版本', '操作'],
      items.map(s => [
        s.name,
        s.previous ?? '—',
        s.version,
        !s.previous ? '安装' : s.previous === s.version ? '保持' : '升级',
      ]),
    )
  },
}

function duration(ms: number) {
  const seconds = Math.floor(ms / 1000)
  if (seconds < 60) return `${seconds}s`
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m`
  return `${Math.floor(seconds / 3600)}h ${Math.floor((seconds % 3600) / 60)}m`
}
export function renderStatus(rows: Awaited<ReturnType<typeof status>>) {
  if (!rows.length) return terminal.report('暂无已安装服务')
  table(
    ['服务', '版本', 'PM2', 'PID', '时长'],
    rows.map(({ item, proc }) => {
      const live = proc?.state === 'online'
      const version = live && proc.version !== item.version ? `${proc.version} → ${item.version}` : item.version
      return [
        item.name,
        version,
        styleText(live ? 'green' : 'yellow', proc?.state ?? '未启动'),
        live ? String(proc.pid) : '—',
        live && proc.since ? duration(Date.now() - proc.since) : '—',
      ]
    }),
  )
}
