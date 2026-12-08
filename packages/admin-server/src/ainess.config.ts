import { createAdminApp } from './app.js'

export default createAdminApp({
  host: process.env.REGISTRY_HOST ?? '127.0.0.1',
  port: Number(process.env.REGISTRY_PORT ?? '9900'),
})
