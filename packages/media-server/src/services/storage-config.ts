import { isAbsolute } from 'node:path'
import { z } from 'zod'

export const storageRootSchema = z.string().refine(isAbsolute)
