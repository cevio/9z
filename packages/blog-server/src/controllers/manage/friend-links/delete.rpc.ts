import { managementApi, result } from '../../../http/api.js'

export default managementApi(models => models.blogFriends.delete, result)
