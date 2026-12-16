export const gatewayNamespacePattern = /^(?!\.{1,2}$)[A-Za-z0-9._~-]+$/u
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

export function splitRequestTarget(target: string) {
  const separator = target.indexOf('?')
  return {
    path: separator < 0 ? target : target.slice(0, separator),
    params: new URLSearchParams(separator < 0 ? '' : target.slice(separator)),
  }
}
