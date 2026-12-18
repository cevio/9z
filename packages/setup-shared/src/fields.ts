import { isIP } from 'node:net'
import { z } from 'zod'
import { confirm as promptConfirm, input, password } from '@inquirer/prompts'

const hostname = z.hostname()
export function isHost(value: string) {
  return isIP(value) !== 0 || (!/^[\d.]+$/u.test(value) && hostname.safeParse(value).success)
}

export function isPort(value: string) {
  return /^\d+$/u.test(value) && Number(value) >= 1 && Number(value) <= 65535
}

export function confirm(message: string, initial = false) {
  return promptConfirm({ message, default: initial })
}

export async function field(message: string, current: unknown, validate?: (value: string) => true | string) {
  if (current != null && typeof current !== 'string' && typeof current !== 'number')
    throw new Error(`请检查配置项 ${message} 的格式`)
  const value = await input({
    message,
    default: current == null ? undefined : String(current),
    validate: raw => (validate ? validate(raw.trim()) : !!raw.trim() || '请填写此项'),
  })
  return value.trim()
}

export async function endpoint(label: string, host: unknown, port: unknown, defaultPort: number) {
  return {
    host: await field(`${label}地址`, host ?? '127.0.0.1', value => isHost(value) || '请输入有效的 IP 地址或主机名'),
    port: Number(
      await field(`${label}端口`, port ?? defaultPort, value => isPort(value) || '请输入 1 到 65535 的整数'),
    ),
  }
}

export function secret(label: string, existing: boolean, required = false) {
  return password({
    message: label + (existing ? '（留空保留原值）' : required ? '' : '（可留空）'),
    toggleMask: false,
    validate: value => !required || existing || !!value || '请填写此项',
  })
}
