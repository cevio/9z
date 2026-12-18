import { styleText } from 'node:util'
import Table from 'cli-table3'
import { confirm } from './fields.js'
import { writeAtomic } from './files.js'

export type PreviewRow = [field: string, before: string, after: string]

function display(value: unknown) {
  return typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean' ? String(value) : '—'
}

export function previewRow(field: string, before: unknown, after: unknown): PreviewRow {
  return [field, display(before), display(after)]
}

export function secretRow(field: string, existing: boolean, changed: boolean): PreviewRow {
  const masked = '已设置（隐藏）'
  return [
    field,
    existing ? masked : '未设置',
    changed ? (existing ? '已修改（隐藏）' : masked) : existing ? '保留原值' : '未设置',
  ]
}

export interface ConfigChange {
  path: string
  content: string
  rows: PreviewRow[]
}

export function report(message: string) {
  console.log(`${styleText('cyan', '›')} ${message}`)
}

export function table(head: string[], rows: string[][]) {
  const cols = process.stdout.columns ?? 100
  const options = {
    head: head.map(s => styleText('cyan', s)),
    style: { head: [], border: [], compact: true },
    wordWrap: true,
    wrapOnWordBoundary: false,
  }
  let out = new Table(options)
  out.push(...rows)
  if (out.width > cols) {
    const widths = head.map((h, i) => Math.max(h.length * 2, ...rows.map(r => r[i].length)) + 2)
    const width = () => widths.reduce((a, b) => a + b, 0) + widths.length + 1
    while (width() > cols && Math.max(...widths) > 7) widths[widths.indexOf(Math.max(...widths))]--
    out = new Table({ ...options, colWidths: widths })
    out.push(...rows)
  }
  console.log(out.toString())
}

export async function confirmAndSave(changes: ConfigChange[]) {
  if (!changes.length) {
    report('配置没有变化')
    return true
  }
  for (const { path, rows } of changes) {
    report(path)
    table(['配置项', '原值', '新值'], rows)
  }
  if (changes.some(change => change.path.endsWith('.config.yaml')))
    report('YAML 仅写入本机配置目录，配置中心可能将变更推送给在线服务。')
  if (!(await confirm('确认保存以上配置？'))) {
    report('已取消保存')
    return false
  }
  for (const { path, content } of changes) {
    writeAtomic(path, content)
    report(`已保存 ${path}`)
  }
  return true
}
