import { operationApi } from '../../http/api.js'
export default operationApi('owner', models => models.resumes.createShare)
