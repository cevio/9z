import type { ComponentProps } from 'react'
import type { ProfilePageData } from '../http/account-page.js'
import AccountPage from './account-page.js'
import ProfilePage from './profile-page.js'

type PageInput = ComponentProps<typeof AccountPage>['input'] | ({ page: 'profile' } & ProfilePageData)

export default function AccountEntry({ input }: { input: PageInput }) {
  if (input.page === 'profile') return <ProfilePage key={input.profile.userId} data={input} />
  return <AccountPage input={input} />
}
