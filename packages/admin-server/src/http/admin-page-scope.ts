import { controlForbidden } from './admin-page-error.js'
import { adminNavigationService } from '@9z/admin-shared'
import { definePageController, forwardScopedPage, splitScopedPagePath } from '@9z/gateway-shared'

export const adminPageScope = definePageController(ctx => async call => {
  const { data, signal } = call
  if (data.namespace !== adminNavigationService) return { status: 404 }
  const next = splitScopedPagePath(data.path)
  if (!next || !(await ctx.models.adminNavigation.containsPage(next, { caller: null, signal }))) {
    return { status: 404 }
  }
  const response = await forwardScopedPage(ctx.micro, call, next)
  if (response.status !== 403) return response
  // A published service can also render its own standalone 403. The control shell owns this URL.
  if ('openStream' in response && data.method !== 'HEAD') await (await response.openStream()).close()
  return controlForbidden(ctx, call)
})
