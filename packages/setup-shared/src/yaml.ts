import { homedir } from 'node:os'
import { basename, join } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { parseConfigDocument, parseConfigNamespace } from '@ainess/config-center-shared'
import { type Document, isMap, isScalar, parseDocument } from 'yaml'
import { readText, samePath, type SetupMode } from './files.js'
import { confirmAndSave, previewRow, type PreviewRow, type ConfigChange } from './preview.js'

export type YamlEditor = (doc: Document) => Promise<PreviewRow[]>

const configDirectory = () => join(homedir(), '.registry', 'configs')
const suffix = '.config.yaml'

export function yamlPath(namespace: string) {
  return join(configDirectory(), parseConfigNamespace(namespace) + suffix)
}

export function isYamlPath(path: string) {
  const name = basename(path)
  if (!name.toLowerCase().endsWith(suffix)) return false
  // Let the filesystem decide whether a different spelling aliases the configuration file.
  return samePath(path, join(configDirectory(), name.slice(0, -suffix.length) + suffix))
}

export async function prepareYaml(
  namespace: string,
  edit: YamlEditor,
  mode: SetupMode = 'edit',
): Promise<ConfigChange | undefined> {
  const path = yamlPath(namespace)
  const source = readText(path, mode)
  if (source === undefined) return
  const doc: Document = parseDocument(source, { stringKeys: true, prettyErrors: false })
  const invalid = new Error(`配置文件格式无效，请检查 ${path}`)
  if (doc.errors.length || doc.warnings.length) throw invalid
  doc.contents ??= doc.createNode({})

  // Use the same input contract as the config center. Parser errors can include credentials.
  function snapshot() {
    try {
      return parseConfigDocument(doc.toJS())
    } catch {
      throw invalid
    }
  }
  const before = snapshot()
  // YAML associates a header comment with the first key, which may disappear on a mode change.
  const first = isMap(doc.contents) ? doc.contents.items[0]?.key : undefined
  const rows = await edit(doc)
  if (isScalar(first) && first.commentBefore && !doc.has(first.value))
    doc.commentBefore = [doc.commentBefore, first.commentBefore].filter(Boolean).join('\n')
  if (isDeepStrictEqual(before, snapshot())) return
  const content = doc.toString({ lineWidth: 0 })
  if (Buffer.byteLength(content) > 1024 * 1024) throw new Error(`配置文件超过 1 MiB ${path}`)
  return { path, content, rows }
}

export async function setupYaml(namespace: string, edit: YamlEditor, mode: SetupMode = 'edit') {
  const change = await prepareYaml(namespace, edit, mode)
  return confirmAndSave(change ? [change] : [])
}

// YAML retains explicit tags on scalar edits. An old !!str would turn a new number back into text.
export function setScalar(doc: Document, path: string[], value: string | number | boolean) {
  const previous = doc.getIn(path, true)
  if (isScalar(previous) && typeof previous.value !== typeof value) delete previous.tag
  doc.setIn(path, value)
}

// Deleting one option must leave its siblings and their comments untouched.
export function removeField(doc: Document, section: string, key: string) {
  const group = doc.get(section)
  if (isMap(group) && group.delete(key) && !group.items.length) doc.delete(section)
}

export function editScalar(doc: Document, path: string[], value: string | number | boolean, label = path.join('.')) {
  const row = previewRow(label, doc.getIn(path), value)
  setScalar(doc, path, value)
  return row
}
