#!/usr/bin/env -S node --
import { runServiceCli } from '@9z/service-start-shared'

await runServiceCli({
  name: 'auth-center-server',
  description: 'Start the authorization center service',
  packageName: '@9z/auth-center-server',
  config: new URL('./ainess.config.js', import.meta.url),
  nodeArgs: ['--conditions=react-server'],
})
