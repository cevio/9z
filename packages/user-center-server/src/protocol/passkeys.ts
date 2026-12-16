export const passkeyNameLimit = 80
export const passkeyVerificationRequired = 'PASSKEY_VERIFICATION_REQUIRED'

export type PasskeySummary = {
  id: string
  name: string
  backupEligible: boolean
  securityKey: boolean
  createdAt: string
  lastUsedAt: string | null
}
