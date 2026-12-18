#!/usr/bin/env -S node --
import { setupCommand } from '@9z/setup-shared/command'
import { runServiceCli } from '@9z/service-start-shared'

await runServiceCli(
  {
    name: 'gateway-server',
    description: 'Start the Gateway service',
    packageName: '@9z/gateway-server',
    config: new URL('./ainess.config.js', import.meta.url),
  },
  setupCommand('创建或更新 Gateway HTTP、上传与 MCP 配置', () => import('./setup/index.js')),
)
