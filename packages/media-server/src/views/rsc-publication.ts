import { randomUUID } from 'node:crypto'
export const publicationFile = new URL('../rsc-publication.json', import.meta.url)
export const mediaEntry = 'library'
export const homeEntry = 'home-block'
export const managementEntry = 'management'
export const newMediaBuildId = () => `build-${randomUUID()}`
