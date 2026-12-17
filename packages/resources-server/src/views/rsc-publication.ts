import { randomUUID } from 'node:crypto'
export const publicationFile = new URL('../rsc-publication.json', import.meta.url)
export const resourceEntry = 'directory'
export const homeEntry = 'home-block'
export const managementEntry = 'management'
export const newResourcesBuildId = () => `build-${randomUUID()}`
