import { select } from '@inquirer/prompts'
import { type Document, isMap, isScalar, isSeq } from 'yaml'
import {
  endpoint,
  field,
  isHost,
  isPort,
  secret,
  secretRow,
  setScalar,
  editScalar,
  previewRow,
  type PreviewRow,
  type YamlEditor,
} from '@9z/setup-shared'

function nodeAddress(node: string) {
  const match = /^(?:\[([^\]]+)\]|([^:]+)):(\d+)$/u.exec(node.trim())
  if (!match) return
  const host = match[1] ?? match[2]
  if (isHost(host) && isPort(match[3])) return { host, port: Number(match[3]) }
}

function formatAddress(host: string, port: number) {
  return `${host.includes(':') ? `[${host}]` : host}:${port}`
}

function currentAddress(node: unknown) {
  if (isMap(node)) {
    const host = node.get('host')
    const port = node.get('port')
    if (typeof host === 'string' && typeof port === 'number') return formatAddress(host, port)
  }
  if (isScalar(node)) {
    if (typeof node.value === 'string' && nodeAddress(node.value)) return node.value
    if (typeof node.value === 'number') return formatAddress('127.0.0.1', node.value)
  }
  throw new Error('请检查 Redis 启动节点的地址和端口')
}

async function editNodes(doc: Document) {
  const nodes = doc.get('startupNodes')
  const initial = isSeq(nodes) ? nodes.items.map(currentAddress).join(',') : '127.0.0.1:6379'
  const addresses = await field(
    'Redis 启动节点（host:port，多个用逗号分隔）',
    initial,
    value => value.split(',').every(nodeAddress) || '请按 host:port 填写有效的启动节点',
  )
  const row = previewRow('Redis 启动节点', isSeq(nodes) ? initial : undefined, addresses)
  if (isSeq(nodes) && addresses === initial) return row
  const next = addresses.split(',').map(nodeAddress)
  if (!isSeq(nodes)) doc.set('startupNodes', doc.createNode(next))
  else {
    // Only replace the endpoints. Node-specific options and YAML comments stay in place.
    nodes.items.splice(next.length)
    for (const [index, address] of next.entries()) {
      const node = nodes.items[index]
      if (isMap(node) && address) {
        node.set('host', address.host)
        node.set('port', address.port)
      } else nodes.set(index, doc.createNode(address))
    }
  }
  return row
}

export const configureRedis: YamlEditor = async doc => {
  const wasCluster = doc.has('startupNodes')
  const mode = await select({
    message: 'Redis 部署模式',
    choices: [
      { name: '单节点', value: 'single' },
      { name: 'Cluster 集群', value: 'cluster' },
    ],
    default: wasCluster ? 'cluster' : 'single',
  })
  const cluster = mode === 'cluster'
  const clusterPassword = ['clusterOptions', 'redisOptions', 'password']
  const previous = doc.getIn(wasCluster ? clusterPassword : ['password'])
  const rows: PreviewRow[] = [
    previewRow(
      'Redis 模式',
      wasCluster ? 'Cluster' : doc.has('host') || doc.has('path') ? '单节点' : undefined,
      cluster ? 'Cluster' : '单节点',
    ),
  ]
  if (cluster) {
    rows.push(await editNodes(doc))
    for (const key of ['host', 'port', 'path', 'password']) doc.delete(key)
  } else {
    if (wasCluster) {
      doc.delete('startupNodes')
      doc.delete('clusterOptions')
      rows.push(previewRow('模式切换', '原集群节点和集群专属选项', '移除'))
    }
    if (doc.has('path')) {
      const path = await field('Redis Socket 路径', doc.get('path'))
      rows.push(editScalar(doc, ['path'], path, 'Redis Socket'))
    } else {
      const { host, port } = await endpoint('Redis ', doc.get('host'), doc.get('port'), 6379)
      rows.push(editScalar(doc, ['host'], host, 'Redis 地址'), editScalar(doc, ['port'], port, 'Redis 端口'))
    }
  }
  const password = await secret('Redis 密码', previous !== undefined)
  const passwordPath = cluster ? clusterPassword : ['password']
  if (password) setScalar(doc, passwordPath, password)
  else if (wasCluster !== cluster && previous !== undefined) doc.setIn(passwordPath, previous)
  rows.push(secretRow('Redis 密码', previous !== undefined, !!password))
  return rows
}
