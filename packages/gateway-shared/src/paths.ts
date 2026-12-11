export const gatewayIngressPrefix = '/-/'

function servicePath(prefix: string, namespace: string, path?: string) {
  return `${prefix}${namespace}${path ? `/${path}` : ''}`
}

export function gatewayHomPath(namespace: string, path?: string) {
  return servicePath(gatewayIngressPrefix, namespace, path)
}

export function gatewayViewPath(namespace: string, path?: string) {
  return servicePath('/', namespace, path)
}

export function normalizeGatewayViewPath(pathname: string) {
  return pathname.replace(/\/+$/u, '') || '/'
}
