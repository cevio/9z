#!/usr/bin/env -S node --
import { runServiceCli } from '@9z/service-start-shared'

await runServiceCli({
  name: 'resume-server',
  description: 'Start the resume service',
  packageName: '@9z/resume-server',
  config: new URL('./ainess.config.js', import.meta.url),
  nodeArgs: ['--conditions=react-server'],
})
