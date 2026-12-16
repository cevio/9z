import { managementApi, created } from '../../../http/api.js'

export default managementApi(models => models.blogPages.create, created, { body: 'markdown' })
