const root = '/mcp'
const oauth = `${root}/oauth`
export const mcpPaths = {
  root,
  register: `${oauth}/register`,
  authorize: `${oauth}/authorize`,
  token: `${oauth}/token`,
  revoke: `${oauth}/revoke`,
  protectedResource: '/.well-known/oauth-protected-resource',
  issuerMetadata: '/.well-known/oauth-authorization-server',
} as const
export const mcpResource = (origin: string) => new URL(root, origin).href
