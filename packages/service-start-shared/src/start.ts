import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createProcessCommand, runCommand } from '@ainess/app-start/command'
import ainessCli from '@ainess/cli/package.json' with { type: 'json' }

type ServiceCli = {
  name: string
  description: string
  packageName: string
  config: URL
  nodeArgs?: readonly string[]
}

export const redisSubscription = {
  namespace: 'redis',
  paths: [['host'], ['port'], ['path'], ['startupNodes'], ['clusterOptions'], ['password']],
} as const

export const typeormSubscription = {
  namespace: 'typeorm',
  paths: [
    ['type'],
    ['host'],
    ['port'],
    ['username'],
    ['password'],
    ['database'],
    ['url'],
    ['schema'],
    ['ssl'],
    ['synchronize'],
    ['installExtensions'],
  ],
} as const

export function registryAddressFromEnv(env: NodeJS.ProcessEnv = process.env) {
  return {
    host: env.REGISTRY_HOST ?? '127.0.0.1',
    port: Number(env.REGISTRY_PORT ?? '9900'),
  }
}

export function runServiceCli(
  { name, description, packageName, config, nodeArgs = [] }: ServiceCli,
  configure?: (program: ReturnType<typeof createProcessCommand>) => void,
) {
  const program = createProcessCommand(name)
    .description(description)
    .option('--env-file <path>', 'Load an environment file', join(homedir(), '.registry', '.env'))
    .action(async ({ envFile }: { envFile: string }) => {
      const workspaceStart = process.env.npm_lifecycle_event === 'start' && process.env.npm_package_name === packageName
      const callingDirectory = workspaceStart ? (process.env.INIT_CWD ?? process.cwd()) : process.cwd()
      const envPath = resolve(callingDirectory, envFile)
      const cli = fileURLToPath(new URL(ainessCli.bin.ainess, import.meta.resolve('@ainess/cli/package.json')))
      const child = spawn(
        process.execPath,
        [...nodeArgs, '--', cli, 'start', '--config-file', fileURLToPath(config), '--env-file', envPath],
        { env: { ...process.env, NODE_ENV: 'production' }, stdio: 'inherit' },
      )

      const interrupt = () => child.kill('SIGINT')
      const terminate = () => child.kill('SIGTERM')
      process.once('SIGINT', interrupt)
      process.once('SIGTERM', terminate)
      try {
        const [code] = await once(child, 'exit')
        process.exitCode = code ?? 1
      } finally {
        process.off('SIGINT', interrupt)
        process.off('SIGTERM', terminate)
      }
    })

  configure?.(program)
  return runCommand(program)
}
