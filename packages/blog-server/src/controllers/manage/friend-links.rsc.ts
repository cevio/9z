import { managementPage, managementRecords } from '../../http/management.js'

export default managementPage('friend-links', async ({ models, data, call }) => ({
  resource: 'friend-links',
  ...(await managementRecords(models.blogFriends, data.rawQuery, call)),
}))
