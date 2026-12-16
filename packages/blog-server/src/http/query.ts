import type { FieldValues } from '@9z/gateway-shared'
import { BlogError } from '../models/operations.js'

export function queryValues(raw: FieldValues, numeric: string[] = []) {
  return Object.fromEntries(
    Object.entries(raw).map(([key, values]) => {
      if (values.length !== 1) throw new BlogError('invalid')
      const [value] = values
      return [key, numeric.includes(key) && /^\d+$/u.test(value) ? Number(value) : value]
    }),
  )
}
