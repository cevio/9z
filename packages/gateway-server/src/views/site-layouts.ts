import { adminLayoutId, controlLayout } from '@9z/admin-shared/layout'

export const adminSiteLayout = { id: adminLayoutId, render: controlLayout }
export const siteLayouts = new Map<string, typeof controlLayout>([[adminSiteLayout.id, adminSiteLayout.render]])
