export const verificationCodeLength = 6
export const verificationCodePattern = `[0-9]{${verificationCodeLength}}`
export const verificationCodeMessage = `请输入 ${verificationCodeLength} 位数字验证码。`

export function normalizeAccountEmail(value: string) {
  return value.trim().toLowerCase()
}
