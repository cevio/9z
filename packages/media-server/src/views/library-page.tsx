import type { FrontInput } from '../protocol/views.js'
import { MediaSession } from './session.js'
import { Front } from './front.js'
import { Styles } from './styles.js'
export default function LibraryPage({ input }: { input: FrontInput }) {
  const access = 'access' in input ? input.access : undefined
  return (
    <>
      <title>个人媒体 · {input.siteName}</title>
      <meta name="robots" content="noindex,nofollow" />
      <Styles />
      <MediaSession
        key={
          'error' in input
            ? input.error
            : [input.access.userId, input.access.level, input.section, input.tagId].join('-')
        }
        access={access}
      >
        <Front input={input} />
      </MediaSession>
    </>
  )
}
