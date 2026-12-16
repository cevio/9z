import { managementApi, result } from '../../../http/api.js'

export default managementApi(models => models.blogPages.delete, result)
