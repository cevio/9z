import { prepareRscPublicationPack } from '@9z/rsc-shared'
import { resume } from '../dist/protocol/routes.js'
import { publicationFile } from '../dist/views/rsc-publication.js'

await prepareRscPublicationPack(publicationFile, resume)
