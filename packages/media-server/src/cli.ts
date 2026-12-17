#!/usr/bin/env -S node --
import { runServiceCli } from '@9z/service-start-shared'

await runServiceCli({
  name: 'media-server',
  description: 'Start the media service',
  packageName: '@9z/media-server',
  config: new URL('./ainess.config.js', import.meta.url),
  nodeArgs: ['--conditions=react-server'],
})
