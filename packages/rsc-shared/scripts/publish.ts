import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { publishRscBuild } from './publish-rsc-build.ts'

const [, , publication, artifactDirectory, extra] = process.argv
if (!publication || !artifactDirectory || extra) {
  throw new TypeError('Usage: node scripts/publish.ts <rsc-publication.json> <absolute-artifact-directory>')
}

console.log(await publishRscBuild(pathToFileURL(resolve(publication)), artifactDirectory))
