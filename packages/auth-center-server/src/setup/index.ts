import { authCenter } from '@9z/auth-center-shared'
import { confirm, field, previewRow, removeField, setScalar, setupYaml, type SetupMode } from '@9z/setup-shared'
import { cookieDomain } from '../services/web-session-config.js'

export function setup(mode: SetupMode) {
  return setupYaml(
    authCenter,
    async doc => {
      const path = ['web', 'cookieDomain']
      const current = doc.getIn(path)
      const share = await confirm('启用跨子域共享登录状态？仅适用于所有子域均可信的站点', current !== undefined)
      if (share) {
        const domain = await field(
          '共享域名',
          current,
          value => cookieDomain.safeParse(value).success || '请输入不带协议、端口和前导点的裸域名',
        )
        setScalar(doc, path, domain)
      } else {
        removeField(doc, 'web', 'cookieDomain')
      }
      return [
        previewRow('共享域名', current ?? '仅当前主机', doc.getIn(path) ?? '仅当前主机'),
        previewRow('生效方式', undefined, '重启授权中心并重新登录'),
      ]
    },
    mode,
  )
}
