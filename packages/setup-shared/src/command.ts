import type { Command } from 'commander'
import type { SetupMode } from './files.js'

type SetupModule = { setup(mode: SetupMode): Promise<boolean> }

// Keep the prompt and YAML dependencies out of the service startup path.
export function setupCommand(description: string, load: () => Promise<SetupModule>) {
  return (program: Command) => {
    program
      .command('setup')
      .description(description)
      .option('--init', '仅在配置文件不存在时创建')
      .action(async ({ init }) => {
        const { setup } = await load()
        const saved = await setup(init ? 'init' : 'edit')
        if (init && !saved) process.exitCode = 130
      })
  }
}
