import { managementApi, result } from '../../../http/api.js'

export default managementApi(models => models.blogComments.delete, result)
