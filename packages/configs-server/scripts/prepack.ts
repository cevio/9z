import { prepareRscPublicationPack } from '@9z/rsc-shared'
import { configsService } from '@9z/configs-shared'
import { publicationFile } from '../dist/views/rsc-publication.js'
await prepareRscPublicationPack(publicationFile, configsService)
