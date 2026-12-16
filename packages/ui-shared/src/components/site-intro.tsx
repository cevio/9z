import type { ReactNode } from 'react'

export function SiteIntro({ title, children }: { title: string; children?: ReactNode }) {
  const dot = title.endsWith('。')
  return (
    <section data-slot="site-intro" className="@container/intro flex min-w-0 flex-col items-start">
      <h2 className="m-0 text-[2.125rem] leading-[1.22] font-semibold tracking-[-.046em] text-balance @min-[35rem]/intro:text-[3rem]">
        {dot ? title.slice(0, -1) : title}
        {dot && <span className="text-site-mark">。</span>}
      </h2>
      {children}
    </section>
  )
}
