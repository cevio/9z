import { registryAddressFromEnv } from '@9z/service-start-shared'
import { createGatewayApp } from './app.js'

export default createGatewayApp(registryAddressFromEnv())
