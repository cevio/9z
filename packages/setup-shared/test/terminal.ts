import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { fileURLToPath } from 'node:url'
import { stripVTControlCharacters } from 'node:util'
import { parse } from 'yaml'

export const save: Answer = ['确认保存', 'y']
export type Answer = [prompt: string, keys: string]

export async function setupWorkspace(t: TestContext, testUrl: string, timeoutMs = 12_000) {
  const cli = fileURLToPath(new URL('../dist/cli.js', testUrl))
  const root = await mkdtemp(join(tmpdir(), '9z-setup-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const configs = join(root, '.registry/configs')
  async function setup(answers: Answer[], args: string[] = [], code = 0) {
    const child = spawn(process.execPath, ['--', cli, 'setup', ...args], {
      cwd: root,
      env: { HOME: root, PATH: root, NO_COLOR: '1' },
      timeout: timeoutMs,
    })
    let output = ''
    let pending = ''
    let index = 0
    for (const stream of [child.stdout, child.stderr]) {
      stream.setEncoding('utf8')
      stream.on('data', (chunk: string) => {
        output += chunk
        pending += chunk
        const next = answers[index]
        if (!next || !stripVTControlCharacters(pending).includes(next[0])) return
        pending = ''
        index++
        child.stdin.write(`${next[1]}\r`)
      })
    }
    const [result] = await once(child, 'close')
    const transcript = stripVTControlCharacters(output)
    assert.equal(result, code, transcript.slice(-600))
    assert.equal(index, answers.length, transcript.slice(-600))
    return transcript
  }
  const path = (name: string) => join(configs, `${name}.config.yaml`)
  const readYaml = async (name: string) => parse(await readFile(path(name), 'utf8'))
  return { root, configs, path, readYaml, setup }
}

export function testSetupInit(testUrl: string, namespace: string) {
  test('setup --init skips an existing file before parsing or prompting', async t => {
    const { setup, path, configs } = await setupWorkspace(t, testUrl)
    const pkg = JSON.parse(await readFile(new URL('../package.json', testUrl), 'utf8'))
    assert.equal(pkg['9z']?.setup, true)
    const file = path(namespace)
    await mkdir(configs, { recursive: true })
    const source = 'invalid: [preserve-this-secret'
    await writeFile(file, source)
    const output = await setup([], ['--init'])
    assert.doesNotMatch(output, /preserve-this-secret|确认保存/u)
    assert.equal(await readFile(file, 'utf8'), source)
  })
}
