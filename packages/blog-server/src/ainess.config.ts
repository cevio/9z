import { registryAddressFromEnv } from '@9z/service-start-shared'
import { createBlogApp } from './app.js'

export default createBlogApp(registryAddressFromEnv())
