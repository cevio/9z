import { frontNavigationService } from '@9z/gateway-shared'
import { prepareRscPublicationPack } from '@9z/rsc-shared'
import { homePublicationFile } from '../dist/views/home-publication.js'

await prepareRscPublicationPack(homePublicationFile, frontNavigationService)
