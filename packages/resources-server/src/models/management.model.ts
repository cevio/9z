import type { UserLevel } from '@9z/user-center-shared'
import { canAccessControl, isSuperAdmin } from '@9z/user-center-shared/users'
import { randomUUID } from 'node:crypto'
import { defineModel, defineModelOperation, type InferModel, type ModelCall } from '@ainess/model'
import { type EntityManager, QueryFailedError, Any, In } from 'typeorm'
import { z } from 'zod'
import { CategoryEntity, MemberEntity, ProjectEntity, ResourceEntity } from '../entities/directory.js'
import { canEdit, canDelete, permissionKeys, type Permission } from '../protocol/permissions.js'
import type { Menu } from '../protocol/routes.js'
import * as inputs from '../protocol/schema.js'
import { projectView, categoryView, resourceView, resourceOrder } from './projections.js'
import { resourceQuery } from './public-queries.js'
import { ResourcesError, required, permit } from './errors.js'

export type Actor = { userId: string; level: UserLevel }
type Access = { db: EntityManager; actor: Actor; write: boolean }
function operation<S extends z.ZodType, T>(
  schema: S,
  write: boolean,
  run: (ctx: Access, input: z.output<S>) => Promise<T>,
) {
  return defineModelOperation({
    schema,
    inject: ['typeorm'],
    async execute(input, { caller, signal }: ModelCall<Actor | null>, { typeorm }) {
      permit(!!caller && canAccessControl(caller.level))
      signal?.throwIfAborted()
      try {
        return await typeorm.transaction(write ? 'READ COMMITTED' : 'REPEATABLE READ', async db => {
          const result = await run({ db, actor: caller, write }, input as z.output<S>)
          signal?.throwIfAborted()
          return result
        })
      } catch (e) {
        if (e instanceof QueryFailedError && ['23505', '23503', '23001'].includes(e.driverError.code))
          throw new ResourcesError('CONFLICT')
        throw e
      }
    },
  })
}
function createRow<T>(fields: T) {
  const now = new Date()
  return { ...fields, id: randomUUID(), createdAt: now, updatedAt: now }
}
async function access({ db, actor, write }: Access, id: string) {
  const project = await db.findOne(ProjectEntity, {
    where: { id },
    ...(write && { lock: { mode: 'pessimistic_write' as const } }),
  })
  // All updates, including revocation, take the parent lock before reading the grant.
  const grants = isSuperAdmin(actor.level)
    ? permissionKeys
    : (await db.findOneBy(MemberEntity, { projectId: id, userId: actor.userId }))?.permissions
  permit(!!grants && grants.includes('read'))
  return { project: required(project), grants }
}
function changes(grants: readonly Permission[], menu: Menu, enabled: boolean, input: Record<string, unknown>) {
  const patch = inputs.definedChanges(input)
  if ('enabled' in patch) permit(grants.includes('toggle'))
  if (Object.keys(patch).some(field => field !== 'enabled')) permit(canEdit(grants, menu, enabled))
  return { ...patch, updatedAt: new Date() }
}
async function category(db: EntityManager, projectId: string, id: string) {
  return required(await db.findOneBy(CategoryEntity, { projectId, id }))
}
async function entry(db: EntityManager, projectId: string, id: string) {
  return required(await resourceQuery(db, projectId, '', false).andWhere('entry.id=:id', { id }).getOne())
}
const range = ({ page, size }: { page: number; size: number }) => ({ skip: (page - 1) * size, take: size })
async function groups({ actor, db }: Access, page?: { page: number; size: number }) {
  const memberships = isSuperAdmin(actor.level) ? [] : await db.findBy(MemberEntity, { userId: actor.userId })
  const grants = new Map(memberships.filter(m => m.permissions.includes('read')).map(m => [m.projectId, m.permissions]))
  permit(isSuperAdmin(actor.level) || grants.size > 0)
  const [rows, total] = await db.findAndCount(ProjectEntity, {
    where: isSuperAdmin(actor.level) ? {} : { id: In([...grants.keys()]) },
    order: resourceOrder,
    ...(page && range(page)),
  })
  return {
    items: rows.map(row => ({
      ...projectView(row),
      permissions: isSuperAdmin(actor.level) ? permissionKeys : required(grants.get(row.id)),
    })),
    total,
  }
}
const member = inputs.projectRef.extend({ userId: inputs.resourceIdSchema })
const saveMember = member.extend({
  permissions: z
    .array(z.enum(permissionKeys))
    .max(permissionKeys.length)
    .refine(items => new Set(items).size === items.length && (!items.length || items.includes('read'))),
})
const model = defineModel('resourceManagement', {
  listGroups: operation(inputs.listProjectsInputSchema, false, async (ctx, input) => ({
    ...input,
    ...(await groups(ctx, input)),
  })),
  groupOptions: operation(z.null(), false, async ctx => (await groups(ctx)).items),
  readGroup: operation(inputs.projectIdInputSchema, false, async (ctx, { id }) =>
    projectView((await access(ctx, id)).project),
  ),
  createGroup: operation(inputs.createProjectInputSchema, true, async ({ actor, db }, input) => {
    permit(isSuperAdmin(actor.level))
    return projectView(await db.save(ProjectEntity, createRow(input)))
  }),
  updateGroup: operation(inputs.updateProjectInputSchema, true, async (ctx, input) => {
    const { project, grants } = await access(ctx, input.id)
    return projectView(
      await ctx.db.save(ProjectEntity, { ...project, ...changes(grants, 'groups', project.enabled, input) }),
    )
  }),
  deleteGroup: operation(inputs.projectIdInputSchema, true, async (ctx, { id }) => {
    permit(isSuperAdmin(ctx.actor.level))
    await access(ctx, id)
    await ctx.db.delete(ProjectEntity, id)
    return { id, deleted: true }
  }),
  listCategories: operation(inputs.listCategoriesInputSchema, false, async (ctx, input) => {
    const { projectId, page, size } = input
    await access(ctx, projectId)
    const [rows, total] = await ctx.db.findAndCount(CategoryEntity, {
      where: { projectId },
      order: resourceOrder,
      ...range(input),
    })
    return { items: rows.map(categoryView), total, page, size }
  }),
  readCategory: operation(inputs.ownedIdInputSchema, false, async (ctx, { projectId, id }) => {
    await access(ctx, projectId)
    return categoryView(await category(ctx.db, projectId, id))
  }),
  createCategory: operation(inputs.createCategoryInputSchema, true, async (ctx, input) => {
    const { projectId } = input
    const { grants } = await access(ctx, projectId)
    permit(canEdit(grants, 'categories', input.enabled))
    if ((await ctx.db.countBy(CategoryEntity, { projectId })) >= inputs.MAX_PROJECT_CATEGORIES)
      throw new ResourcesError('LIMIT_REACHED')
    return categoryView(await ctx.db.save(CategoryEntity, createRow(input)))
  }),
  updateCategory: operation(inputs.updateCategoryInputSchema, true, async (ctx, input) => {
    const { grants } = await access(ctx, input.projectId)
    const row = await category(ctx.db, input.projectId, input.id)
    return categoryView(
      await ctx.db.save(CategoryEntity, { ...row, ...changes(grants, 'categories', row.enabled, input) }),
    )
  }),
  deleteCategory: operation(inputs.ownedIdInputSchema, true, async (ctx, { projectId, id }) => {
    const { grants } = await access(ctx, projectId)
    const row = await category(ctx.db, projectId, id)
    permit(canDelete(grants, row.enabled))
    await ctx.db.delete(CategoryEntity, id)
    return { id, deleted: true }
  }),
  listEntries: operation(inputs.listResourcesInputSchema, false, async (ctx, input) => {
    const { projectId, page, size, categoryId, query } = input
    await access(ctx, projectId)
    const builder = resourceQuery(ctx.db, projectId, query, false)
    if (categoryId) {
      await category(ctx.db, projectId, categoryId)
      builder.andWhere('entry.categoryId=:categoryId', { categoryId })
    }
    const [rows, total] = await builder.offset(range(input).skip).limit(size).getManyAndCount()
    return { items: rows.map(resourceView), page, size, total }
  }),
  readEntry: operation(inputs.ownedIdInputSchema, false, async (ctx, { projectId, id }) => {
    await access(ctx, projectId)
    return resourceView(await entry(ctx.db, projectId, id))
  }),
  createEntry: operation(inputs.createResourceInputSchema, true, async (ctx, { projectId, ...input }) => {
    const { grants } = await access(ctx, projectId)
    permit(canEdit(grants, 'entries', input.enabled))
    await category(ctx.db, projectId, input.categoryId)
    return resourceView(await ctx.db.save(ResourceEntity, createRow(input)))
  }),
  updateEntry: operation(inputs.updateResourceInputSchema, true, async (ctx, input) => {
    const { grants } = await access(ctx, input.projectId)
    const row = await entry(ctx.db, input.projectId, input.id)
    const patch = changes(grants, 'entries', row.enabled, input)
    if (input.categoryId) await category(ctx.db, input.projectId, input.categoryId)
    return resourceView(await ctx.db.save(ResourceEntity, { ...row, ...patch }))
  }),
  deleteEntry: operation(inputs.ownedIdInputSchema, true, async (ctx, { projectId, id }) => {
    const { grants } = await access(ctx, projectId)
    const row = await entry(ctx.db, projectId, id)
    permit(canDelete(grants, row.enabled))
    await ctx.db.delete(ResourceEntity, id)
    return { id, deleted: true }
  }),
  listMembers: operation(
    inputs.listMembersInputSchema.extend({ administratorIds: z.array(inputs.resourceIdSchema) }),
    false,
    async (ctx, { projectId, page, administratorIds }) => {
      permit(isSuperAdmin(ctx.actor.level))
      await access(ctx, projectId)
      const size = 10
      const [items, total] = await ctx.db.findAndCount(MemberEntity, {
        where: { projectId, userId: Any(administratorIds) },
        order: { userId: 'ASC' },
        ...range({ page, size }),
      })
      return { items, total, page, size }
    },
  ),
  memberAccess: operation(inputs.projectRef, false, async (ctx, { projectId }) => {
    permit(isSuperAdmin(ctx.actor.level))
    await access(ctx, projectId)
  }),
  memberPermissions: operation(
    inputs.projectRef.extend({ ids: z.array(inputs.resourceIdSchema) }),
    false,
    async (ctx, { projectId, ids }) => {
      permit(isSuperAdmin(ctx.actor.level))
      await access(ctx, projectId)
      const rows = await ctx.db.findBy(MemberEntity, { projectId, userId: In(ids) })
      return new Map(rows.map(row => [row.userId, row.permissions]))
    },
  ),
  saveMember: operation(saveMember, true, async (ctx, { permissions, ...ref }) => {
    permit(isSuperAdmin(ctx.actor.level))
    await access(ctx, ref.projectId)
    if (permissions.length) await ctx.db.save(MemberEntity, { ...ref, permissions })
    else await ctx.db.delete(MemberEntity, ref)
    return (await ctx.db.findOneBy(MemberEntity, ref))?.permissions ?? []
  }),
})
declare module '@ainess/model' {
  interface ModelTypes {
    resourceManagement: InferModel<typeof model>
  }
}
export default model
