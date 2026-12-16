import { site, siteDefaults, siteInfoSchema } from '@9z/home-shared/site'
import { ControlShell, type ControlShellProps } from '@9z/admin-server/layout'
import { configId, configsService, settingsPath, type ConfigRecord } from '@9z/configs-shared'
import { gatewayHomPath } from '@9z/gateway-shared/paths'
import { Empty, EmptyHeader, EmptyTitle } from '@9z/ui-shared/empty'
import { SettingsProvider, SettingsDirectory, SettingsEditor } from './settings-editor.js'

type SettingsInput = Omit<ControlShellProps, 'siteName'> & { records: ConfigRecord[] }
export default function Settings({ input: { records, ...shell } }: { input: SettingsInput }) {
  const values = records.find(r => configId(r.definition) === configId(site))?.values
  const siteName = siteInfoSchema.safeParse(values).data?.name ?? siteDefaults.name
  if (!records.length)
    return (
      <ControlShell {...shell} siteName={siteName} title="设置">
        <Empty>
          <EmptyHeader>
            <EmptyTitle>还没有已发布的配置</EmptyTitle>
          </EmptyHeader>
        </Empty>
      </ControlShell>
    )
  const sorted = records.toSorted((a, b) => {
    const rank = (record: ConfigRecord) => {
      return configId(record.definition) === configId(site) ? 0 : 1
    }
    return (
      rank(a) - rank(b) ||
      a.definition.namespace.localeCompare(b.definition.namespace) ||
      a.definition.title.localeCompare(b.definition.title, 'zh-CN')
    )
  })
  return (
    <SettingsProvider records={sorted} savePath={gatewayHomPath(configsService, settingsPath)}>
      <ControlShell {...shell} siteName={siteName} title="设置" secondary={<SettingsDirectory />}>
        <SettingsEditor />
      </ControlShell>
    </SettingsProvider>
  )
}
