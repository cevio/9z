import { registryAddressFromEnv } from '@9z/service-start-shared'
import { createHomeApp } from './app.js'

export default createHomeApp(registryAddressFromEnv())
