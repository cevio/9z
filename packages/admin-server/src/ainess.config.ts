import { registryAddressFromEnv } from '@9z/service-start-shared'
import { createAdminApp } from './app.js'

export default createAdminApp(registryAddressFromEnv())
