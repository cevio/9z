import type { ScopeCatalog } from '@9z/user-center-shared/scopes'

/** Only account-bound, currently active permissions reach this policy. */
export function delegablePermissions(owned: ScopeCatalog[], requested?: string[]) {
  const allowed = requested && new Set(requested)
  const groups = owned
    .map(group => ({
      ...group,
      permissions: group.permissions.filter(p => p.delegable && (!allowed || allowed.has(p.scope))),
    }))
    .filter(group => group.permissions.length > 0)
  return { groups, available: groups.flatMap(group => group.permissions.map(item => item.scope)) }
}

export function consentOptions(owned: ScopeCatalog[], requested?: string[], previous?: string[], review?: string[]) {
  const permissions = delegablePermissions(owned, requested)
  const items = permissions.groups.flatMap(group => group.permissions)
  const selected = items.filter(p => {
    if (review) return review.includes(p.scope)
    if (previous) return previous.includes(p.scope) && (requested !== undefined || p.risk === 'normal')
    return p.risk === 'normal'
  })
  return {
    ...permissions,
    selected: selected.map(p => p.scope),
  }
}
export function validateSelection(selected: string[], shown: string[], current: string[]) {
  return (
    selected.length > 0 &&
    new Set(selected).size === selected.length &&
    selected.every(scope => shown.includes(scope) && current.includes(scope))
  )
}
