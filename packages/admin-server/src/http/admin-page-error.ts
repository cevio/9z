import type { PageErrorRenderer } from '@9z/gateway-shared'

export const adminPageError: PageErrorRenderer =
  ({ controlShell, logger, siteBrand }) =>
  ({ status, cause }, { signal }) => {
    if (status >= 500 && cause !== undefined) logger.error(cause)

    const { target, render } = controlShell.pageError
    return {
      status,
      target,
      openStream() {
        return render({
          target,
          identifierPrefix: '0',
          input: { status, brand: siteBrand.current },
          context: null,
          signal,
        })
      },
    }
  }
