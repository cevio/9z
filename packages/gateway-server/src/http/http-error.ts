import { RpcError } from '@ainess/rpc'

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
  if (!(error instanceof RpcError)) return
  if (error.code === 'NOT_FOUND') return new GatewayHttpError(404, 'No matching service route')
  if (error.code === 'UNAVAILABLE') return new GatewayHttpError(503, 'Target service is unavailable')
  if (error.code === 'DEADLINE_EXCEEDED') return new GatewayHttpError(504, 'Target service deadline exceeded')
  return new GatewayHttpError(502, 'Target service response failed')
}
