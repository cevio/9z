import { createGatewayApp } from './app.js'

export default createGatewayApp({
  host: process.env.REGISTRY_HOST ?? '127.0.0.1',
  port: Number(process.env.REGISTRY_PORT ?? '9900'),
})
