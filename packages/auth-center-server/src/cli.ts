#!/usr/bin/env -S node --
import { setupCommand } from '@9z/setup-shared/command'
import { runServiceCli } from '@9z/service-start-shared'

await runServiceCli(
  {
    name: 'auth-center-server',
    description: 'Start the authorization center service',
    packageName: '@9z/auth-center-server',
    config: new URL('./ainess.config.js', import.meta.url),
    nodeArgs: ['--conditions=react-server'],
  },
  setupCommand('创建或更新 Web 会话共享域名配置', () => import('./setup/index.js')),
)
