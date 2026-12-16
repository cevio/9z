import { managementPage, managementRecords } from '../../http/management.js'

export default managementPage('pages', async ({ models, data, call }) => ({
  resource: 'pages',
  ...(await managementRecords(models.blogPages, data.rawQuery, call, filters =>
    filters.position === 'null' ? { ...filters, position: null } : filters,
  )),
}))
