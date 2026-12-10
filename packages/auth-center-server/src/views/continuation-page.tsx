import type { AuthorizationContinueView } from '../protocol/authorization-protocol.js'
import ContinuationView from './continuation-view.js'

export default function ContinuationPage({ input }: { input: AuthorizationContinueView }) {
  return <ContinuationView input={input} />
}
