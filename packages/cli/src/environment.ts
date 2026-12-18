import { homedir } from 'node:os'
import { join } from 'node:path'
import { parseEnv } from 'node:util'

export const defaultEnvironment = join(homedir(), '.registry', '.env')

// Match entire assignments, including multiline quoted values belonging to other keys.
const assignment =
  /^([ \t]*(?:export[ \t]+)?([\w.-]+)[ \t]*=[ \t]*)("[^"]*"|'[^']*'|`[^`]*`|[^\r\n#]*?)(?=[ \t]*(?:#|$))/gmu

export function updateEnvironment(source: string, updates: Record<string, string>) {
  const current = parseEnv(source)
  const changes = new Map(Object.entries(updates).filter(([key, value]) => current[key] !== value))
  if (!changes.size) return source
  const newline = source.includes('\r\n') ? '\r\n' : '\n'
  let content = source.replace(assignment, (line, prefix, key) => (changes.has(key) ? prefix + changes.get(key) : line))
  for (const [key, value] of changes) {
    if (Object.hasOwn(current, key)) continue
    if (content && !content.endsWith('\n')) content += newline
    content += `${key}=${value}${newline}`
  }
  const next = parseEnv(content)
  if (Object.entries(updates).some(([key, value]) => next[key] !== value))
    throw new Error('无法更新环境文件，请检查 Registry 变量格式')
  return content
}
