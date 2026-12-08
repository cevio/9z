import { METHODS } from 'node:http'
import type { HttpMethod, HttpRouteMiddleware } from '@ainess/http'
import type { HttpControllerDefinition } from '@ainess/http/controllers'

export function allHttpMethods(handler: HttpRouteMiddleware) {
  const [first, ...rest] = METHODS
  // Ainess's native router accepts Node HTTP methods at runtime, including QUERY.
  const route = (method: string): HttpControllerDefinition => ({
    method: method as HttpMethod,
    middlewares: [handler],
  })
  return [route(first), ...rest.map(route)] as const
}
