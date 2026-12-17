import { registryAddressFromEnv } from '@9z/service-start-shared'
import { createResumeApp } from './app.js'

export default createResumeApp(registryAddressFromEnv())
