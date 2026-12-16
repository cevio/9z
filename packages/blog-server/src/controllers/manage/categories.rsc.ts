import { managementPage, managementRecords } from '../../http/management.js'

export default managementPage('categories', async ({ models, data, call }) => ({
  resource: 'categories',
  ...(await managementRecords(models.blogCategories, data.rawQuery, call)),
}))
