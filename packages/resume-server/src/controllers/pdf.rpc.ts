import { definePublicHOMController, type HomRequest } from '@9z/gateway-shared'
import { RpcMode } from '@ainess/rpc'
import { failure, problem } from '../http/api.js'
import { resumeCodeSchema } from '../protocol/contracts.js'
import { renderResumePdf } from '../pdf/render.js'
import { resumePdfFilename } from '../pdf/document.js'

export default definePublicHOMController(ctx => ({
  mode: RpcMode.ServerStream,
  binary: true as const,
  pathParam: true as const,
  async handle({ data, signal }: { data: HomRequest; signal: AbortSignal }) {
    const [path, code] = data.path.split('/')
    if (
      data.method !== 'GET' ||
      path !== 'pdf' ||
      data.path !== `pdf/${code}` ||
      data.requestTarget.includes('?') ||
      data.body !== undefined ||
      data.upload ||
      !resumeCodeSchema.safeParse(code).success
    )
      return failure('not-found', '分享已失效')
    try {
      const read = () => ctx.models.resumes.readShare({ code }, { caller: null, signal })
      const { document } = await read()
      const bytes = await renderResumePdf(document, signal)
      await read()
      return {
        type: 'application/pdf',
        filename: resumePdfFilename(document.basics.name),
        fallback: 'resume.pdf',
        bytes,
      }
    } catch (error) {
      return problem(error, signal)
    }
  },
}))
