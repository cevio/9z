import { managementPage, managementRecords } from '../../http/management.js'

export default managementPage('comments', async ({ models, data, call }) => ({
  resource: 'comments',
  ...(await managementRecords(models.blogComments, data.rawQuery, call)),
}))
