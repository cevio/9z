import { defineModel, type InferModel } from '@ainess/model'
import { BlogFriendLinkEntity } from '../entities/friend-link.js'
import { byId, friendInput } from '../protocol/inputs.js'
import { catalog } from './catalog.js'
import { manage, existing } from './operations.js'

function setEnabled(enabled: boolean) {
  return manage(byId, async (db, { id }) => {
    const friends = db.getRepository(BlogFriendLinkEntity)
    await friends.update({ id }, { enabled })
    return existing(await friends.findOneBy({ id }))
  })
}
const model = defineModel('blogFriends', {
  ...catalog(BlogFriendLinkEntity, friendInput, friendInput.extend(byId.shape), 'sortOrder'),
  enable: setEnabled(true),
  disable: setEnabled(false),
})

declare module '@ainess/model' {
  interface ModelTypes {
    blogFriends: InferModel<typeof model>
  }
}
export default model
