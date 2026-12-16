import { managementApi, changed } from '../../../http/api.js'

export default managementApi(models => models.blogComments.approve, changed)
