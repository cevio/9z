import { rpcFailureStatus } from '@9z/gateway-shared'

export class GatewayHttpError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    options?: ErrorOptions,
  ) {
    super(message, options)
  }
}

export function rpcHttpError(error: unknown): GatewayHttpError | undefined {
  if (error instanceof GatewayHttpError) return error
  const status = rpcFailureStatus(error)
  if (status === undefined) return
  return new GatewayHttpError(status, rpcFailureMessages[status] ?? 'Target service response failed')
}

const rpcFailureMessages: Readonly<Partial<Record<number, string>>> = {
  404: 'No matching service route',
  503: 'Target service is unavailable',
  504: 'Target service deadline exceeded',
}
