export const verificationCodeLength = 6
export const verificationCodePattern = `[0-9]{${verificationCodeLength}}`
export const verificationCodeMessage = `请输入 ${verificationCodeLength} 位数字验证码。`

export const profileLimits = { nickname: 80, url: 2048, bio: 500 } as const

export function normalizeAccountEmail(value: string) {
  return value.trim().toLowerCase()
}
