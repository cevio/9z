import { defineModel, type InferModel } from '@ainess/model'
import { library } from './library.js'
import { files } from './content.js'
import { conversions } from './processing.js'
import { uploads } from './uploads.js'
const model = defineModel('mediaLibrary', { ...library, ...uploads, ...conversions, ...files })
declare module '@ainess/model' {
  interface ModelTypes {
    mediaLibrary: InferModel<typeof model>
  }
}
export default model
