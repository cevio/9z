import { registryAddressFromEnv } from '@9z/service-start-shared'
import { createResourcesApp } from './app.js'

export default createResourcesApp(registryAddressFromEnv())
