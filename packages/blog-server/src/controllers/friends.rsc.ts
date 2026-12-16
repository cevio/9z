import { linesPage, type LinesRequest } from '../http/lines.js'

async function friends({ read, call }: LinesRequest) {
  const items = await read.listFriends({}, call)
  return { kind: 'friends', title: '友链', items } as const
}

export default linesPage('friends', friends)
