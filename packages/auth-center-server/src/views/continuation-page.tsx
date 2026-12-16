import type { AuthorizationContinueView } from '@9z/auth-center-shared'
import type { ConsentView } from '../models/oauth.model.js'
import McpConsent from './mcp-consent.js'
import ContinuationView from './continuation-view.js'

export default function ContinuationPage({
  input,
}: {
  input: (AuthorizationContinueView & { siteName: string }) | { consent: ConsentView }
}) {
  if ('consent' in input) return <McpConsent input={input.consent} />
  return <ContinuationView input={input} />
}
