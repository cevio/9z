import { randomUUID } from 'node:crypto'
export const publicationFile = new URL('../rsc-publication.json', import.meta.url)
export const resumeEntry = 'resume'
export const newResumeBuildId = () => `build-${randomUUID()}`
