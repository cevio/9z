import { registryAddressFromEnv } from '@9z/service-start-shared'
import { createUserCenterApp } from './app.js'

export default createUserCenterApp(registryAddressFromEnv())
