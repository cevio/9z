import {
  contributionKey,
  homeContributions,
  homeLinks,
  type HomeLayout,
  homeLayoutSchema,
  type HomePageData,
  type HomeSaveResult,
} from '@9z/home-shared'
import { defineModel, defineModelOperation, type InferModel } from '@ainess/model'
import type {} from '@ainess/typeorm'
import { type EntityManager, In } from 'typeorm'
import { z } from 'zod'
import { layoutEntity, publicationEntity } from '../entities/home.js'
import { readPublications } from './front-navigation.model.js'

const id = 1

async function readHomeLayout(manager: EntityManager): Promise<HomeLayout> {
  const row = await manager.getRepository(layoutEntity).findOneBy({ id })
  return row ? { revision: row.revision, ...row.content } : { revision: 0, title: '个人网站', footer: '', blocks: [] }
}

export async function readHomePage(manager: EntityManager): Promise<HomePageData> {
  const navigation = await readPublications(manager)
  const layout = await readHomeLayout(manager)
  const published = new Map(homeContributions(navigation).map(entry => [contributionKey(entry), entry.rsc]))
  const blocks: HomePageData['blocks'] = []
  for (const block of layout.blocks) {
    if (block.kind !== 'rsc') blocks.push(block)
    else {
      const target = published.get(contributionKey(block))
      if (target) blocks.push({ kind: 'rsc', namespace: block.namespace, target })
    }
  }
  return { title: layout.title, footer: layout.footer, links: homeLinks(navigation), blocks }
}

async function saveLayout(manager: EntityManager, input: HomeLayout, signal?: AbortSignal): Promise<HomeSaveResult> {
  const layout = await readHomeLayout(manager)
  if (input.revision !== layout.revision) return { error: 'conflict' }

  // Existing references retain their position even while a service is withdrawn.
  const placed = new Set(layout.blocks.filter(block => block.kind === 'rsc').map(contributionKey))
  const added = input.blocks.filter(block => block.kind === 'rsc').filter(block => !placed.has(contributionKey(block)))
  if (added.length) {
    // Hold only the publications used by new placements until the layout update commits.
    const snapshots = await manager.getRepository(publicationEntity).find({
      where: { namespace: In([...new Set(added.map(block => block.namespace))]) },
      lock: { mode: 'pessimistic_read' },
    })
    const available = new Set(homeContributions(snapshots).map(contributionKey))
    if (added.some(block => !available.has(contributionKey(block)))) return { error: 'unavailable' }
  }

  signal?.throwIfAborted()
  const { revision: expected, ...content } = input
  const revision = expected + 1
  const layouts = manager.getRepository(layoutEntity)
  if (expected === 0) {
    const inserted = await layouts
      .createQueryBuilder()
      .insert()
      .values({ id, revision, content })
      .orIgnore()
      .returning('id')
      .execute()
    if (!inserted.raw.length) return { error: 'conflict' }
  } else {
    const updated = await layouts.update({ id, revision: expected }, { revision, content })
    if (!updated.affected) return { error: 'conflict' }
  }
  return { revision }
}

const model = defineModel('homeLayout', {
  read: defineModelOperation({
    schema: z.null(),
    inject: ['typeorm'],
    async execute(_input, { signal }, { typeorm }) {
      signal?.throwIfAborted()
      return readHomeLayout(typeorm.manager)
    },
  }),
  save: defineModelOperation({
    schema: homeLayoutSchema,
    inject: ['typeorm'],
    async execute(input, { signal }, { typeorm }) {
      signal?.throwIfAborted()
      return typeorm.transaction(manager => saveLayout(manager, input, signal))
    },
  }),
})

declare module '@ainess/model' {
  interface ModelTypes {
    homeLayout: InferModel<typeof model>
  }
}
export default model
