import { managementApi, changed } from '../../../http/api.js'

export default managementApi(models => models.blogPages.update, changed, { body: 'markdown' })
