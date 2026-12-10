#!/usr/bin/env -S node --
import { runServiceCli } from '@9z/service-start-shared'

await runServiceCli({
  name: 'admin-server',
  description: 'Start the Admin service',
  packageName: '@9z/admin-server',
  config: new URL('./ainess.config.js', import.meta.url),
  nodeArgs: ['--conditions=react-server'],
})
