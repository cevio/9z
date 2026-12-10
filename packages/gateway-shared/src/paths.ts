export const gatewayIngressPrefix = '/-/'
export const gatewayAlternateViewPrefix = '/~/'

function servicePath(prefix: string, namespace: string, path?: string) {
  return `${prefix}${namespace}${path ? `/${path}` : ''}`
}

export function gatewayHomPath(namespace: string, path?: string) {
  return servicePath(gatewayIngressPrefix, namespace, path)
}

export function gatewayViewPath(namespace: string, path?: string, { alternate = false } = {}) {
  return servicePath(alternate ? gatewayAlternateViewPrefix : '/', namespace, path)
}

export function normalizeGatewayViewPath(pathname: string) {
  const path = pathname.startsWith(gatewayAlternateViewPrefix)
    ? pathname.slice(gatewayAlternateViewPrefix.length - 1)
    : pathname
  return path.replace(/\/+$/u, '') || '/'
}
