import type { HomePreview } from '@9z/home-shared/home-layout'
import { HomeList } from '@9z/home-shared/home-list'
import { latestPostsTitle } from '../protocol/routes.js'

export default function LatestPosts({ input }: { input: HomePreview }) {
  return <HomeList title={latestPostsTitle} data={input} />
}
