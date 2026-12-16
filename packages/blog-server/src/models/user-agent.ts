export function summarizeUserAgent(userAgent: string | null | undefined): string | null {
  if (!userAgent) return null
  const browser = matchLabel(userAgent, [
    [/Edg(?:A|iOS)?\//, 'Edge'],
    [/OPR\//, 'Opera'],
    [/(?:Chrome|CriOS)\//, 'Chrome'],
    [/(?:Firefox|FxiOS)\//, 'Firefox'],
    [/Version\/[^ ]+.*Safari\//, 'Safari'],
  ])
  const platform = matchLabel(userAgent, [
    [/iPhone|iPod/, 'iPhone'],
    [/iPad/, 'iPad'],
    [/Android/, 'Android'],
    [/Windows NT/, 'Windows'],
    [/Macintosh|Mac OS X/, 'macOS'],
    [/Linux/, 'Linux'],
  ])
  return [browser, platform].filter(Boolean).join(' · ') || null
}
function matchLabel(value: string, candidates: readonly (readonly [RegExp, string])[]): string | undefined {
  return candidates.find(([pattern]) => pattern.test(value))?.[1]
}
