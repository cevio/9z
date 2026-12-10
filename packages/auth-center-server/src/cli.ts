#!/usr/bin/env -S node --
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import ainessCli from '@ainess/cli/package.json' with { type: 'json' }
import { Command } from 'commander'

const program = new Command('auth-center-server')
  .description('Start the authorization center service')
  .option('--env-file <path>', 'Load an environment file', join(homedir(), '.registry', '.env'))
  .parse()

const { envFile } = program.opts<{ envFile: string }>()
const workspaceStart =
  process.env.npm_lifecycle_event === 'start' && process.env.npm_package_name === '@9z/auth-center-server'
const callingDirectory = workspaceStart ? (process.env.INIT_CWD ?? process.cwd()) : process.cwd()
const envPath = resolve(callingDirectory, envFile)
const configPath = fileURLToPath(new URL('./ainess.config.js', import.meta.url))
const ainessPath = fileURLToPath(new URL(ainessCli.bin.ainess, import.meta.resolve('@ainess/cli/package.json')))

const child = spawn(
  process.execPath,
  ['--conditions=react-server', '--', ainessPath, 'start', '--config-file', configPath, '--env-file', envPath],
  { env: { ...process.env, NODE_ENV: 'production' }, stdio: 'inherit' },
)

process.once('SIGINT', () => child.kill('SIGINT'))
process.once('SIGTERM', () => child.kill('SIGTERM'))
const [code] = await once(child, 'exit')
process.exitCode = code ?? 1
