import { managementApi, changed } from '../../../http/api.js'

export default managementApi(models => models.blogFriends.disable, changed)
