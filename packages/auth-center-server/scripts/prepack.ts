import { prepareRscPublicationPack } from '@9z/rsc-shared'
import { authCenter } from '@9z/auth-center-shared'
import { publicationFile } from '../dist/views/rsc-publication.js'

await prepareRscPublicationPack(publicationFile, authCenter)
