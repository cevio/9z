import { managementApi, result } from '../../../http/api.js'

export default managementApi(
  models => models.blogPosts.options,
  page => result(page),
)
