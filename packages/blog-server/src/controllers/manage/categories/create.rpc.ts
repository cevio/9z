import { managementApi, created } from '../../../http/api.js'

export default managementApi(models => models.blogCategories.create, created)
