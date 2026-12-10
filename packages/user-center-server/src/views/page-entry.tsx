import type { ComponentProps } from 'react'
import AccountPage from './account-page.js'

export default function AccountEntry(props: ComponentProps<typeof AccountPage>) {
  return <AccountPage {...props} />
}
