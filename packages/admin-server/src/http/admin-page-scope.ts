import { adminNavigationService } from '@9z/admin-shared'
import { definePageController, forwardScopedPage, splitScopedPagePath } from '@9z/gateway-shared'

export const adminPageScope = definePageController(ctx => async call => {
  const { data, signal } = call
  if (data.namespace !== adminNavigationService) return { status: 404 }
  const next = splitScopedPagePath(data.path)
  if (!next || !(await ctx.models.adminNavigation.containsPage(next, { caller: null, signal }))) {
    return { status: 404 }
  }
  return forwardScopedPage(ctx.micro, call, next)
})
