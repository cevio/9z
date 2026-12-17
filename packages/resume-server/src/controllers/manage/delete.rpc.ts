import { operationApi } from '../../http/api.js'
export default operationApi('admin', models => models.resumeManagement.delete)
