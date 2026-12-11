export type ScopedPagePath = { namespace: string; path: string }

function pathSegments(value: string) {
  const segments = value.split('/')
  return segments.every(Boolean) ? segments : undefined
}

export function splitScopedPagePath(value: string): ScopedPagePath | undefined {
  const segments = pathSegments(value)
  if (!segments || segments.length < 2) return
  const [namespace, ...remaining] = segments
  return { namespace, path: remaining.join('/') }
}

export function matchesPageProviderPath(value: string, providers: readonly string[]): boolean {
  const segments = pathSegments(value)
  return (
    segments !== undefined &&
    providers.length > 0 &&
    providers.length < segments.length &&
    providers.every((provider, index) => provider === segments[index])
  )
}
