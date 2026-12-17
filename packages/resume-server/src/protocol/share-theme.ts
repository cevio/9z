import { z } from 'zod'

export const resumeShareThemeSchema = z.enum(['paper', 'navy', 'sage', 'graphite', 'terracotta', 'swiss'])
export type ResumeShareTheme = z.infer<typeof resumeShareThemeSchema>
export const DEFAULT_RESUME_SHARE_THEME: ResumeShareTheme = 'navy'

export const RESUME_SHARE_THEMES = [
  { id: 'paper', letter: 'A', name: '纸白', style: '经典文档', description: '宋体标题与暖白纸色，让内容成为主角。' },
  { id: 'navy', letter: 'B', name: '深蓝', style: '商务双栏', description: '深蓝个人侧栏，完整清晰的专业信息层次。' },
  { id: 'sage', letter: 'C', name: '松绿', style: '轻盈现代', description: '横向名片与开放分栏，留白舒展、阅读轻松。' },
  { id: 'graphite', letter: 'D', name: '石墨', style: '暗色技术志', description: '石墨底色与章节索引，呈现技术积累。' },
  {
    id: 'terracotta',
    letter: 'E',
    name: '陶土',
    style: '温暖作品集',
    description: '陶土色封面与项目展签，突出代表作品。',
  },
  { id: 'swiss', letter: 'F', name: '赤线', style: '瑞士网格', description: '黑白大字与赤色标记，直接、有序。' },
] as const satisfies readonly {
  id: ResumeShareTheme
  letter: string
  name: string
  style: string
  description: string
}[]
