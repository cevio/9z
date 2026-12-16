import { defineModel, type InferModel } from '@ainess/model'
import { BlogTagEntity } from '../entities/tag.js'
import { byId, tagInput } from '../protocol/inputs.js'
import { catalog } from './catalog.js'

const model = defineModel('blogTags', catalog(BlogTagEntity, tagInput, tagInput.extend(byId.shape), 'name'))

declare module '@ainess/model' {
  interface ModelTypes {
    blogTags: InferModel<typeof model>
  }
}
export default model
