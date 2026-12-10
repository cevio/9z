import { createUserCenterApp } from './app.js'

export default createUserCenterApp({
  host: process.env.REGISTRY_HOST ?? '127.0.0.1',
  port: Number(process.env.REGISTRY_PORT ?? '9900'),
})
