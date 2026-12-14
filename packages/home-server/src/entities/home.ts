import type { FrontNavigation, HomeLayout } from '@9z/home-shared'
import { EntitySchema } from 'typeorm'

// PostgreSQL int8 reads as a string. The wire schemas accept only safe integer revisions.
const revision = { type: 'bigint', transformer: { to: String, from: Number } } as const

export const publicationEntity = new EntitySchema<FrontNavigation>({
  name: 'HomePublication',
  tableName: 'home_publications',
  columns: {
    namespace: { type: 'text', primary: true },
    revision,
    // Keep the exact JSON strings allowed by the publication protocol, including unpaired surrogates.
    entries: { type: 'simple-json' },
  },
})

export const layoutEntity = new EntitySchema<{
  id: number
  revision: number
  content: Omit<HomeLayout, 'revision'>
}>({
  name: 'HomeLayout',
  tableName: 'home_layouts',
  columns: {
    id: { type: 'integer', primary: true },
    revision,
    content: { type: 'simple-json' },
  },
})
