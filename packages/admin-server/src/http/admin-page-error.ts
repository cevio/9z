import type { PageErrorRenderer } from '@9z/gateway-shared'
import { pageErrorEntryId } from '../views/rsc-publication.js'

export const adminPageError: PageErrorRenderer =
  ({ controlShell, logger }) =>
  ({ status, cause }, { signal }) => {
    if (status >= 500 && cause !== undefined) logger.error(cause)

    const target = { ...controlShell.target(), entryId: pageErrorEntryId }
    return {
      status,
      target,
      openStream() {
        return controlShell.render({ target, identifierPrefix: '0', input: { status }, context: null, signal })
      },
    }
  }
