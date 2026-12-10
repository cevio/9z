import type { AuthorizationContinueView } from '@9z/auth-center-shared'
import ContinuationView from './continuation-view.js'

export default function ContinuationPage({ input }: { input: AuthorizationContinueView }) {
  return <ContinuationView input={input} />
}
