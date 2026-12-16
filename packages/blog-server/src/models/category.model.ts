import { defineModel, type InferModel } from '@ainess/model'
import { BlogCategoryEntity } from '../entities/category.js'
import { byId, categoryInput } from '../protocol/inputs.js'
import { catalog } from './catalog.js'

const model = defineModel(
  'blogCategories',
  catalog(BlogCategoryEntity, categoryInput, categoryInput.extend(byId.shape), 'sortOrder'),
)

declare module '@ainess/model' {
  interface ModelTypes {
    blogCategories: InferModel<typeof model>
  }
}
export default model
