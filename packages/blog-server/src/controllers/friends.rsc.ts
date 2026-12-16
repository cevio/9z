import { linesPage, type LinesRequest } from '../http/lines.js'

async function friends({ read, call, friendLinks }: LinesRequest) {
  const items = await read.listFriends({ order: friendLinks.order }, call)
  return { kind: 'friends', title: '友链', items, settings: friendLinks } as const
}

export default linesPage('friends', friends)
