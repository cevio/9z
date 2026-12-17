import { registryAddressFromEnv } from '@9z/service-start-shared'
import { createMediaApp } from './app.js'

export default createMediaApp(registryAddressFromEnv())
