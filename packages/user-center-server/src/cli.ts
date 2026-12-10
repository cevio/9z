#!/usr/bin/env -S node --
import { runServiceCli } from '@9z/service-start-shared'

await runServiceCli({
  name: 'user-center-server',
  description: 'Start the user center service',
  packageName: '@9z/user-center-server',
  config: new URL('./ainess.config.js', import.meta.url),
  nodeArgs: ['--conditions=react-server'],
})
