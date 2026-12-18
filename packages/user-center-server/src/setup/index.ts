import { randomBytes } from 'node:crypto'
import {
  confirm,
  field,
  isPort,
  secret,
  secretRow,
  previewRow,
  editScalar,
  setScalar,
  type PreviewRow,
  setupYaml,
  type SetupMode,
  type YamlEditor,
} from '@9z/setup-shared'
import { userCenter } from '@9z/user-center-shared'
import { select } from '@inquirer/prompts'
import { passkeySettings, smtpConfigSchema, smtpFields, verificationSettings } from '../services/account-config.js'

const configureSmtp: YamlEditor = async doc => {
  const rows: PreviewRow[] = []
  const smtp = (key: string) => doc.getIn(['smtp', key])
  const host = await field('SMTP 主机', smtp('host'))
  const port = Number(
    await field('SMTP 端口', smtp('port') ?? 465, value => isPort(value) || '请输入 1 到 65535 的整数'),
  )
  const tls = await select({
    message: 'SMTP 加密方式',
    choices: smtpFields.shape.tls.options,
    default: smtpFields.shape.tls.safeParse(smtp('tls')).data ?? 'tls',
  })
  rows.push(
    editScalar(doc, ['smtp', 'host'], host, 'SMTP 主机'),
    editScalar(doc, ['smtp', 'port'], port, 'SMTP 端口'),
    editScalar(doc, ['smtp', 'tls'], tls, '加密方式'),
  )

  const existing = doc.hasIn(['smtp', 'password'])
  if (await confirm('启用 SMTP 认证？', existing || doc.hasIn(['smtp', 'username']))) {
    const username = await field('SMTP 用户名', smtp('username'))
    const password = await secret('SMTP 密码', existing, true)
    rows.push(editScalar(doc, ['smtp', 'username'], username, 'SMTP 用户名'))
    if (password) setScalar(doc, ['smtp', 'password'], password)
    rows.push(secretRow('SMTP 密码', existing, !!password))
  } else {
    if (existing || doc.hasIn(['smtp', 'username'])) rows.push(previewRow('SMTP 认证', '已启用', '移除用户名和密码'))
    doc.deleteIn(['smtp', 'username'])
    doc.deleteIn(['smtp', 'password'])
  }

  const fromName = ['smtp', 'from', 'name']
  const fromAddress = ['smtp', 'from', 'address']
  const name = await field('发件人名称（可选）', doc.getIn(fromName), () => true)
  const address = await field(
    '发件人邮箱',
    doc.getIn(fromAddress),
    value => smtpFields.shape.from.shape.address.safeParse(value).success || '请输入有效的邮箱地址',
  )
  rows.push(editScalar(doc, fromAddress, address, '发件人邮箱'))
  if (name || doc.hasIn(fromName)) rows.push(previewRow('发件人名称', doc.getIn(fromName), name || undefined))
  if (name) setScalar(doc, fromName, name)
  else doc.deleteIn(fromName)
  if (!smtpConfigSchema.safeParse(doc.toJS().smtp).success) throw new Error('请检查 SMTP 配置和认证信息')
  return rows
}

const configurePasskey: YamlEditor = async doc => {
  if (!(await confirm('启用 Passkey 通行密钥？', doc.has('passkey')))) {
    const enabled = doc.has('passkey')
    doc.delete('passkey')
    return enabled ? [previewRow('Passkey', '已启用', '移除 RP ID 和可信来源')] : []
  }
  const rpId = await field(
    'Passkey RP ID',
    doc.getIn(['passkey', 'rpId']),
    value => passkeySettings.unwrap().shape.rpId.safeParse(value).success || '请填写域名或 localhost',
  )
  const previous = doc.toJS().passkey?.origins
  const initial =
    Array.isArray(previous) && previous.every(value => typeof value === 'string') ? previous.join(',') : undefined
  const origins = (raw: string) => raw.split(',').map(value => value.trim())
  const input = await field(
    '可信来源（多个用逗号分隔）',
    initial,
    value =>
      passkeySettings.safeParse({ rpId, origins: origins(value) }).success ||
      '请填写 RP ID 或其子域的 HTTPS 来源，本机可用 http://localhost',
  )
  const rpChange = editScalar(doc, ['passkey', 'rpId'], rpId, 'Passkey RP ID')
  if (input !== initial) doc.setIn(['passkey', 'origins'], doc.createNode(origins(input)))
  if (!passkeySettings.safeParse(doc.toJS().passkey).success)
    throw new Error('请检查 passkey 配置，仅支持 rpId 和 origins')
  return [rpChange, previewRow('可信来源', initial, origins(input).join(','))]
}

export function setup(mode: SetupMode) {
  return setupYaml(
    userCenter,
    async doc => {
      const path = ['verification', 'secret']
      const existing = doc.hasIn(path)
      if (!existing) setScalar(doc, path, randomBytes(32).toString('hex'))
      if (!verificationSettings.safeParse(doc.toJS().verification).success)
        throw new Error('请检查 verification.secret，密钥至少需要 32 个字符')
      return [
        secretRow('验证码密钥', existing, !existing),
        ...(await configureSmtp(doc)),
        ...(await configurePasskey(doc)),
        previewRow('生效方式', undefined, '重启用户中心'),
      ]
    },
    mode,
  )
}
