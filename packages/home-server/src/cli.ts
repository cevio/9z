#!/usr/bin/env -S node --
import { runServiceCli } from '@9z/service-start-shared'

await runServiceCli({
  name: 'home-server',
  description: 'Start the Home service',
  packageName: '@9z/home-server',
  config: new URL('./ainess.config.js', import.meta.url),
})
