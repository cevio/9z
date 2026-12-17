import type { HomeListPreview } from '@9z/home-shared/home-layout'
import { HomeList } from '@9z/home-shared/home-list'

export default function LatestPosts({ input }: { input: { title: string; data: HomeListPreview } | null }) {
  return input && <HomeList {...input} />
}
