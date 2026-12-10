import { registryAddressFromEnv } from '@9z/service-start-shared'
import { createAuthCenterApp } from './app.js'

export default createAuthCenterApp(registryAddressFromEnv())
