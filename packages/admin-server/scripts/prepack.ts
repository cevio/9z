import { prepareRscPublicationPack } from '@9z/rsc-shared'
import { adminNavigationService } from '@9z/admin-shared'
import { rscPublicationFile } from '../dist/views/rsc-publication.js'

await prepareRscPublicationPack(rscPublicationFile, adminNavigationService)
