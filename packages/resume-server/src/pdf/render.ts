import { addAbortSignal } from 'node:stream'
import { fileURLToPath } from 'node:url'
import { maxDownloadBytes } from '@9z/gateway-shared'
import pdfMake from 'pdfmake'
import { resumePublicDocumentSchema, type ResumePublicDocument } from '../protocol/contracts.js'
import { createResumePdfDefinition } from './document.js'

const regular = fileURLToPath(new URL('./fonts/NotoSansSC-Regular.otf', import.meta.url))
const bold = fileURLToPath(new URL('./fonts/NotoSansSC-Bold.otf', import.meta.url))

export async function renderResumePdf(document: ResumePublicDocument, signal: AbortSignal): Promise<Buffer> {
  signal.throwIfAborted()
  const validated = resumePublicDocumentSchema.parse(document)
  pdfMake.setFonts({ NotoSansSC: { normal: regular, bold, italics: regular, bolditalics: bold } })
  pdfMake.setLocalAccessPolicy(path => path === regular || path === bold)
  pdfMake.setUrlAccessPolicy(() => false)
  const stream = await pdfMake.createPdf(createResumePdfDefinition(validated)).getStream()
  addAbortSignal(signal, stream)
  const chunks: Buffer[] = []
  let size = 0
  if (!signal.aborted) stream.end()
  for await (const chunk of stream) {
    size += chunk.byteLength
    if (size > maxDownloadBytes) throw new Error('PDF output exceeds its transfer bound')
    chunks.push(chunk)
  }
  signal.throwIfAborted()
  return Buffer.concat(chunks, size)
}
