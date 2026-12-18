import {
  editScalar,
  endpoint,
  field,
  previewRow,
  secret,
  secretRow,
  setScalar,
  type PreviewRow,
  type YamlEditor,
} from '@9z/setup-shared'

export const configureTypeorm: YamlEditor = async doc => {
  const rows: PreviewRow[] = []
  if (doc.has('type') && doc.get('type') !== 'postgres') throw new Error('仅支持 PostgreSQL 数据源')
  rows.push(editScalar(doc, ['type'], 'postgres'))

  if (doc.has('url')) {
    // Keep a URL-based connection intact instead of mixing in host or password overrides.
    const url = await secret('数据库连接 URL', true)
    if (url) {
      if (!URL.canParse(url) || !/^postgres(ql)?:\/\//u.test(url)) throw new Error('请输入 PostgreSQL 连接 URL')
      setScalar(doc, ['url'], url)
    }
    rows.push(secretRow('数据库连接 URL', true, !!url))
  } else {
    const { host, port } = await endpoint('数据库', doc.get('host'), doc.get('port'), 5432)
    const username = await field('数据库用户名', doc.get('username') ?? 'postgres')
    const existing = doc.has('password')
    const password = await secret('数据库密码', existing)
    const database = await field('数据库名称', doc.get('database') ?? '9z')
    const schema = await field('数据库 Schema', doc.get('schema') ?? 'public')
    if (password) setScalar(doc, ['password'], password)
    rows.push(
      editScalar(doc, ['host'], host, '数据库地址'),
      editScalar(doc, ['port'], port, '数据库端口'),
      editScalar(doc, ['username'], username, '用户名'),
      secretRow('密码', existing, !!password),
      editScalar(doc, ['database'], database, '数据库'),
      editScalar(doc, ['schema'], schema, 'Schema'),
    )
  }
  rows.push(editScalar(doc, ['synchronize'], true), previewRow('生效方式', undefined, '重启相关服务'))
  return rows
}
