import { gatewayService } from '@9z/gateway-shared'
import { mcpOrigin } from '@9z/mcp-shared/config'
import {
  confirm,
  field,
  isPort,
  removeField,
  editScalar,
  previewRow,
  type PreviewRow,
  setupYaml,
  type SetupMode,
  type YamlEditor,
} from '@9z/setup-shared'
import { isTimerDelay } from '@ainess/runtime'
import { z } from 'zod'
import { gatewayIngressSettingsSchema } from '../http/ingress.js'

const limits = {
  shutdownTimeoutMs: z.custom<number>(value => isTimerDelay(value, 0)).default(30_000),
  ...gatewayIngressSettingsSchema.omit({ uploadDirectory: true }).shape,
}
const labels = {
  shutdownTimeoutMs: '停机超时（毫秒）',
  maxJsonBytes: 'JSON 请求体上限（字节）',
  maxUploadBytes: '上传总大小上限（字节）',
  maxUploadFileBytes: '单文件上限（字节）',
  maxUploadFiles: '上传文件数上限',
  maxUploadFields: '表单字段数上限',
  maxUploadFieldBytes: '单字段上限（字节）',
  uploadReceiveTimeoutMs: '上传接收超时（毫秒）',
  uploadTtlMs: '暂存目录保留时间（毫秒）',
} satisfies Record<keyof typeof limits, string>

const configureGateway: YamlEditor = async doc => {
  const rows: PreviewRow[] = []
  const http = (key: string) => doc.getIn(['http', key])
  function setHttp(key: string, value: string | number) {
    rows.push(editScalar(doc, ['http', key], value))
  }

  const port = await field(
    'HTTP 端口',
    http('port') ?? 3000,
    value => value === '0' || isPort(value) || '请输入 0 到 65535 的整数',
  )
  setHttp('port', Number(port))
  const directory = await field(
    '上传暂存目录',
    http('uploadDirectory'),
    value => gatewayIngressSettingsSchema.shape.uploadDirectory.safeParse(value).success || '请输入绝对路径',
  )
  setHttp('uploadDirectory', directory)

  const advanced = await confirm('配置 HTTP 和上传高级参数？')
  for (const key of Object.keys(labels) as (keyof typeof labels)[]) {
    const rule = limits[key]
    const current = http(key)
    if (!advanced) {
      if (!rule.safeParse(current).success) throw new Error(`请在高级参数中修正 http.${key}`)
      continue
    }
    const value = await field(
      `${labels[key]} ${key}`,
      current ?? rule.parse(undefined),
      raw =>
        (/^\d+$/u.test(raw) && rule.safeParse(Number(raw)).success) ||
        (key === 'shutdownTimeoutMs' ? '请输入有效的非负毫秒数' : '请输入范围内的正整数'),
    )
    setHttp(key, Number(value))
  }

  const path = ['mcp', 'origin']
  if (await confirm('启用 MCP？', doc.hasIn(path))) {
    const origin = await field(
      'MCP 对外访问地址',
      doc.getIn(path),
      value => mcpOrigin.safeParse(value).success || '请输入有效的来源，例如 https://example.org，不带路径或末尾斜杠',
    )
    rows.push(editScalar(doc, path, origin))
  } else {
    if (doc.hasIn(path)) rows.push(previewRow('mcp.origin', doc.getIn(path), '未启用'))
    removeField(doc, 'mcp', 'origin')
  }
  return rows
}

export function setup(mode: SetupMode) {
  return setupYaml(gatewayService, configureGateway, mode)
}
