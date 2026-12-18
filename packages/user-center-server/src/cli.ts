#!/usr/bin/env -S node --
import { setupCommand } from '@9z/setup-shared/command'
import { runServiceCli } from '@9z/service-start-shared'

await runServiceCli(
  {
    name: 'user-center-server',
    description: 'Start the user center service',
    packageName: '@9z/user-center-server',
    config: new URL('./ainess.config.js', import.meta.url),
    nodeArgs: ['--conditions=react-server'],
  },
  setupCommand('创建或更新验证码、SMTP 与 Passkey 配置', () => import('./setup/index.js')),
)
