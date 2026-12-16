import { managementApi, changed } from '../../../http/api.js'

export default managementApi(models => models.blogCategories.update, changed)
