import { registryAddressFromEnv } from '@9z/service-start-shared'
import { createConfigsApp } from './app.js'

export default createConfigsApp(registryAddressFromEnv())
