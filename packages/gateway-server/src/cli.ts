#!/usr/bin/env -S node --
import { runServiceCli } from '@9z/service-start-shared'

await runServiceCli({
  name: 'gateway-server',
  description: 'Start the Gateway service',
  packageName: '@9z/gateway-server',
  config: new URL('./ainess.config.js', import.meta.url),
})
