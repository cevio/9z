import { z } from 'zod'

export const cookieDomain = z.string().regex(z.regexes.domain, 'Web 会话共享域名应为不含协议和端口的域名。').optional()
