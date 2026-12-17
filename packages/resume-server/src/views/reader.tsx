'use client'
import type { LucideIcon } from 'lucide-react'
import type { Theme, Entry, ChapterKey, Draft } from './presentation.js'
import { apiPath } from '../protocol/routes.js'
import { Avatar, AvatarFallback, AvatarImage } from '@9z/ui-shared/avatar'
import { Button } from '@9z/ui-shared/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@9z/ui-shared/tooltip'
import { useState, useEffect, useLayoutEffect } from 'react'
import ChevronLeft from 'lucide-react/icons/chevron-left'
import Link2 from 'lucide-react/icons/link-2'
import Check from 'lucide-react/icons/check'
import CalendarDays from 'lucide-react/icons/calendar-days'
import ArrowUpRight from 'lucide-react/icons/arrow-up-right'
import Download from 'lucide-react/icons/download'
import Mail from 'lucide-react/icons/mail'
import MapPin from 'lucide-react/icons/map-pin'
import Phone from 'lucide-react/icons/phone'
import Globe from 'lucide-react/icons/globe'
import MessageCircle from 'lucide-react/icons/message-circle'
import BriefcaseBusiness from 'lucide-react/icons/briefcase-business'
import { RadioGroup, RadioGroupItem } from '@9z/ui-shared/radio-group'
import { themes, themeKeys, keyName, join, padded, dateText, filled } from './presentation.js'
import { RichText, useInteractive } from './controls.js'
function DownloadResume({ code }: { code: string }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button asChild className="pdf-link" variant="default">
          <a download href={apiPath(`pdf/${code}`)} aria-label="下载 PDF">
            <Download aria-hidden="true" strokeWidth={1.85} />
            <span>PDF</span>
          </a>
        </Button>
      </TooltipTrigger>
      <TooltipContent data-ui-theme="site" side="bottom" sideOffset={8}>
        下载 PDF
      </TooltipContent>
    </Tooltip>
  )
}

function ContactList({ doc }: { doc: Draft }) {
  const { basic: b, display } = doc
  const lines: [LucideIcon, string | false, string?][] = [
    [MapPin, b.city],
    [CalendarDays, b.birthDate && `${b.birthDate} 出生`],
    [BriefcaseBusiness, b.workStartMonth && `${b.workStartMonth} 参加工作`],
    [Mail, display.email && b.email, `mailto:${b.email}`],
    [Phone, display.phone && b.phone],
    [MessageCircle, display.wechat && b.wechat && `微信 ${b.wechat}`],
    [Globe, b.homepage?.replace(/^https?:\/\//i, '').replace(/\/$/, ''), b.homepage],
  ]
  const contacts = lines.filter(([, value]) => value)
  if (!contacts.length) return null
  return (
    <address className="contacts">
      {contacts.map(([Icon, value, href]) => {
        const external = /^https?:\/\//i.test(href || '')
        return (
          <div className="contact-line" key={Icon.displayName}>
            <Icon aria-hidden="true" strokeWidth={1.7} />
            {href && (external || href.startsWith('mailto:')) ? (
              <a
                href={href}
                target={external ? '_blank' : undefined}
                rel={external ? 'noopener noreferrer' : undefined}
              >
                {value}
                {external && <ArrowUpRight aria-hidden="true" className="external-mark" />}
              </a>
            ) : (
              <span>{value}</span>
            )}
          </div>
        )
      })}
    </address>
  )
}
function Identity({ doc, theme }: { doc: Draft; theme: Theme }) {
  const b = doc.basic
  return (
    <header className="identity">
      {theme === 'navy' && (
        <svg aria-hidden="true" className="engraving" viewBox="0 0 230 192" fill="none">
          {Array.from({ length: 15 }, (_, i) => i).map(i => (
            <path
              key={48 + i * 9}
              stroke="currentColor"
              strokeWidth=".8"
              d={`M${48 + i * 9} -5 Q${58 + i * 9} ${70 + i * 2} ${102 + i * 8} ${92 + i * 6} T251 ${114 + i * 6}`}
            />
          ))}
        </svg>
      )}
      {theme === 'terracotta' && (
        <svg
          aria-hidden="true"
          className="clay-print"
          viewBox="0 0 360 260"
          fill="none"
          preserveAspectRatio="xMidYMax slice"
        >
          <rect width="360" height="260" fill="#db9976" />
          <circle cx="245" cy="79" r="48" fill="#ffe4bc" />
          <path fill="#bb583a" d="M0 187Q90 98 187 163T360 132V260H0Z" />
          <path fill="#843829" d="M0 227Q109 264 208 190Q286 131 360 147V260H0Z" />
          <path fill="#672e26" d="M0 260V136A92 92 0 0 1 184 136V260H137V140A45 45 0 0 0 47 140V260Z" />
          <path fill="#f3bd94" d="M0 260V130A83 83 0 0 1 166 130V260H132V134A49 49 0 0 0 34 134V260Z" />
        </svg>
      )}
      {['sage', 'navy'].includes(theme) && (
        <Avatar className="ident-avatar" aria-hidden="true">
          {/^https?:\/\//i.test(b.avatarUrl) && <AvatarImage referrerPolicy="no-referrer" src={b.avatarUrl} alt="" />}
          <AvatarFallback>{Array.from(b.name || '')[0] || '·'}</AvatarFallback>
        </Avatar>
      )}
      <div className="bio">
        <h1>{b.name}</h1>
        {b.title && <p className="job-title">{b.title}</p>}
      </div>
      <ContactList doc={doc} />
    </header>
  )
}
function ReadEntry({
  value: v,
  kind,
  ordinal = 0,
  theme,
}: {
  value: Entry
  kind: ChapterKey
  ordinal?: number
  theme?: Theme
}) {
  const title = v.company || v.school || v.name || v.title
  const subtitle = join(v.position, v.role, v.major, v.degree)
  const date = dateText(v)
  const linked = /^https?:\/\//i.test(v.url || '')
  if (kind === 'skill')
    return (
      <li className="skill-row">
        <strong>{v.name}</strong>
        <span>{join(v.category, v.level)}</span>
      </li>
    )
  return (
    <div className="read-entry">
      {theme === 'terracotta' && kind === 'project' && (
        <span className="print-number" aria-hidden="true">
          {padded(ordinal)}
        </span>
      )}
      <div className="entry-lead">
        <h3>
          {linked ? (
            <a className="inline-flex items-center gap-1" href={v.url} target="_blank" rel="noopener noreferrer">
              {title}
              <ArrowUpRight className="size-4" aria-hidden="true" />
            </a>
          ) : (
            title
          )}
        </h3>
        {subtitle && <span className="sub">{subtitle}</span>}
      </div>
      {date && <span className="date">{date}</span>}
      {(['description', 'contributions', 'outcome'] as const).map(
        field => v[field] && <RichText text={v[field]} key={field} />,
      )}
    </div>
  )
}
function sectionTitle(kind: ChapterKey, theme: Theme) {
  if (theme === 'sage' && kind === 'work') return '职业经历'
  if (theme === 'sage' && kind === 'inline') return '关于我'
  if ((theme === 'sage' || theme === 'terracotta') && kind === 'project') return '代表项目'
  return keyName(kind)
}
function ReadSection({ kind, theme, doc, ordinal }: { kind: ChapterKey; theme: Theme; doc: Draft; ordinal: number }) {
  const rows = doc.job
  return (
    <section id={`resume-share-${kind}`} className={`resume-section ${kind}`} tabIndex={-1}>
      <h2>
        {(theme === 'graphite' || theme === 'swiss') && <span aria-hidden="true">{padded(ordinal)}</span>}
        {sectionTitle(kind, theme)}
      </h2>
      {kind === 'inline' ? (
        <RichText text={doc.inline} />
      ) : kind === 'job' ? (
        <div className="job-line">
          {(['role', 'cities', 'mode', 'availability', 'salary'] as const).map(
            field => rows[field] && <span key={field}>{rows[field]}</span>,
          )}
        </div>
      ) : kind === 'skill' ? (
        <ul className="skill-list">
          {doc.skill.map(v => (
            <ReadEntry kind={kind} value={v} key={v.id} />
          ))}
        </ul>
      ) : (
        <div className="read-entries">
          {doc[kind].map((v, i) => (
            <ReadEntry kind={kind} theme={theme} ordinal={i + 1} value={v} key={v.id} />
          ))}
        </div>
      )}
    </section>
  )
}
function ChapterIndex({ chapters }: { chapters: ChapterKey[] }) {
  const [active, setActive] = useState(chapters[0])
  useEffect(() => {
    function update() {
      const top = window.innerHeight * 0.28
      const passed = chapters.filter(
        k => (document.getElementById(`resume-share-${k}`)?.getBoundingClientRect().top ?? Infinity) <= top,
      )
      const atEnd =
        window.scrollY > 0 && window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 1
      const focused = chapters.find(k => document.activeElement?.id === `resume-share-${k}`)
      setActive(atEnd ? focused || chapters[chapters.length - 1] : passed.at(-1) || chapters[0])
    }
    update()
    window.addEventListener('scroll', update, { passive: true })
    return () => window.removeEventListener('scroll', update)
  }, [chapters])
  return (
    <nav aria-label="章节目录" className="read-index">
      {chapters.map((k, i) => (
        <Button
          variant="ghost"
          className="h-auto justify-start rounded-none font-normal leading-[inherit] whitespace-normal"
          key={k}
          asChild
        >
          <a
            href={`#resume-share-${k}`}
            aria-current={active === k ? 'location' : undefined}
            onClick={e => {
              e.preventDefault()
              const target = document.getElementById(`resume-share-${k}`)
              target?.focus({ preventScroll: true })
              target?.scrollIntoView({
                block: 'start',
                behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
              })
              setActive(k)
            }}
          >
            <span aria-hidden="true">{padded(i + 1)}</span>
            {keyName(k)}
          </a>
        </Button>
      ))}
    </nav>
  )
}
const sideSections: Partial<Record<Theme, ChapterKey[]>> = {
  navy: ['school', 'skill'],
  sage: ['work', 'school', 'skill'],
  graphite: ['skill'],
  terracotta: ['school', 'skill'],
  swiss: ['school', 'skill'],
}
export function ResumeReader({ doc, theme, code }: { doc: Draft; theme: Theme; code?: string }) {
  const visible = doc.display.order.filter(k => !doc.display.hidden.includes(k) && filled(doc, k))
  const side = visible.filter(k => sideSections[theme]?.includes(k))
  const main = visible.filter(k => !side.includes(k))
  const sections = (list: ChapterKey[], offset = 0) =>
    list.map((k, i) => <ReadSection key={k} kind={k} theme={theme} doc={doc} ordinal={offset + i + 1} />)
  const index = theme === 'graphite' && main.length > 0
  return (
    <main className={`read ${theme}${code ? ' shared' : ''}`} data-resume-theme={theme}>
      <article className={`folio${!side.length && !index ? ' no-side' : ''}`}>
        {code && <DownloadResume code={code} />}
        <Identity doc={doc} theme={theme} />
        {index && <ChapterIndex chapters={main} />}
        <div className="body-sections">{sections(main)}</div>
        {!!side.length && <div className="side-sections">{sections(side, main.length)}</div>}
      </article>
    </main>
  )
}
const themeHue = {
  paper: '#896449',
  navy: '#173350',
  sage: '#488163',
  graphite: '#252b2c',
  terracotta: '#a44931',
  swiss: '#df371d',
}
function ThemeMiniature({ id }: { id: Theme }) {
  const ink =
    { paper: '', navy: '', terracotta: '', sage: '#234936', graphite: '#e0e8e7', swiss: '#111111' }[id] || '#222d38'
  const accent = id === 'graphite' ? '#99e4c4' : themeHue[id]
  const block = (x: number, y: number, width: number, color = ink) => (
    <g fill={color}>
      <rect x={x} y={y} width={width * 0.37} height="3" />
      <g opacity=".35">
        <rect x={x} y={y + 9} width={width} height="2" />
        <rect x={x} y={y + 15} width={width * 0.8} height="2" />
      </g>
    </g>
  )
  return (
    <svg viewBox="0 0 210 128" className="w-full rounded border" aria-hidden="true">
      <rect
        width="210"
        height="128"
        fill={
          {
            paper: '#fffefb',
            navy: 'white',
            sage: '#f8faf6',
            graphite: '#181b1d',
            terracotta: '#fffaf3',
            swiss: 'white',
          }[id]
        }
      />
      {id === 'navy' ? (
        <>
          <rect width="66" height="128" fill={accent} />
          <rect x="12" y="12" width="18" height="18" rx="5" fill="#d1e5fa" />
          {block(12, 42, 43, 'white')}
          {block(12, 80, 43, 'white')}
          {block(80, 18, 106)}
          {block(80, 52, 106)}
          {block(80, 86, 106)}
        </>
      ) : id === 'sage' ? (
        <>
          <rect x="12" y="12" width="186" height="39" rx="9" fill="#deecdf" />
          <circle cx="35" cy="31" r="12" fill={accent} />
          {block(56, 23, 78)}
          {block(146, 23, 38)}
          {block(16, 64, 86)}
          {block(117, 64, 73)}
          {block(16, 94, 86)}
          {block(117, 94, 73)}
        </>
      ) : id === 'terracotta' ? (
        <>
          <rect width="210" height="52" fill={accent} />
          <rect x="136" width="74" height="52" fill="#db9976" />
          <circle cx="186" cy="18" r="10" fill="#ffe4bc" />
          <path d="M136 52V28A19 19 0 0 1 174 28V52H164V28A9 9 0 0 0 146 28V52" fill="#fac398" />
          {block(16, 16, 84, 'white')}
          {block(15, 67, 36, accent)}
          {block(70, 67, 122)}
          {block(15, 98, 36, accent)}
          {block(70, 98, 122)}
        </>
      ) : (
        <>
          {id === 'swiss' && <rect x="14" y="8" width="182" height="4" fill={accent} />}
          <rect x={id === 'paper' ? 78 : 16} y="22" width="54" height={id === 'swiss' ? 13 : 7} fill={ink} />
          <path d="M15 47H195" stroke={ink} opacity=".6" />
          {id === 'graphite' && <path d="M16 60V110" stroke={accent} />}
          {block(23, 60, 37, accent)}
          {block(78, 60, 114)}
          {block(23, 91, 37, accent)}
          {block(78, 91, 114)}
        </>
      )}
    </svg>
  )
}

export function ThemePicker({ value, change }: { value: Theme; change: (v: Theme) => void }) {
  return (
    <RadioGroup
      aria-label="简历主题"
      value={value}
      onValueChange={v => change(v as Theme)}
      className="theme-options grid grid-cols-2 gap-3 sm:grid-cols-3"
    >
      {themeKeys.map(key => (
        <RadioGroupItem
          key={key}
          value={key}
          className="aspect-auto size-auto rounded-lg border p-2 text-left text-sm text-foreground shadow-none outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring data-[state=checked]:border-primary data-[state=checked]:ring-1 data-[state=checked]:ring-primary"
        >
          <ThemeMiniature id={key} />
          <div className="mt-2 flex items-center justify-between px-1">
            <span>{themes[key]}</span>
            {value === key && <Check className="size-4 text-primary" />}
          </div>
        </RadioGroupItem>
      ))}
    </RadioGroup>
  )
}
export function PrivatePreview({
  doc,
  theme,
  proof,
  back,
  pick,
  share,
}: {
  doc: Draft
  theme: Theme
  proof: boolean
  back: () => void
  pick: () => void
  share: () => void
}) {
  const interactive = useInteractive()
  useLayoutEffect(() => {
    window.scrollTo(0, 0)
  }, [])
  return (
    <>
      <div
        inert={!interactive}
        className="sticky top-0 z-10 flex flex-wrap items-center gap-2 border-b bg-background px-4 py-3 md:px-7"
      >
        <Button size="sm" variant="ghost" onClick={back}>
          <ChevronLeft />
          {proof ? '返回分享设置' : '返回编辑'}
        </Button>
        <span className="mr-auto text-xs text-muted-foreground">{themes[theme]} · 仅自己可见</span>
        {!proof && (
          <>
            <Button size="sm" variant="outline" onClick={pick}>
              切换主题
            </Button>
            <Button size="sm" onClick={share}>
              <Link2 />
              保存并生成分享
            </Button>
          </>
        )}
      </div>
      <ResumeReader key={theme} doc={doc} theme={theme} />
    </>
  )
}
