import { randomUUID } from 'node:crypto'

export const publicationFile = new URL('../rsc-publication.json', import.meta.url)
export const linesEntry = 'lines'
export const manageEntry = 'manage'
export const latestPostsEntry = 'latest-posts'

export const newBlogBuildId = () => `build-${randomUUID()}`
