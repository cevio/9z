'use client'

import { useState, type CSSProperties, type ReactNode } from 'react'
import { ImageIcon } from '@radix-ui/react-icons'
import type { PublicEntry } from '../protocol/views.js'

export default function ResourceCover({
  entry,
  children,
  style,
}: {
  entry: PublicEntry
  children?: ReactNode
  style?: CSSProperties
}) {
  const [broken, setBroken] = useState(false)
  return (
    <span
      className="relative grid aspect-[2/3] place-items-center overflow-hidden rounded-[12px] bg-[#dcd9e4]"
      role="img"
      aria-label={`${entry.title}海报`}
      style={style}
    >
      {entry.coverUrl && !broken ? (
        <img
          ref={image => {
            // A cached failure may have fired before React attached the error listener.
            if (image?.complete && !image.naturalWidth) setBroken(true)
          }}
          src={entry.coverUrl}
          alt=""
          loading="lazy"
          className="absolute inset-0 size-full object-cover"
          onError={() => setBroken(true)}
        />
      ) : (
        <ImageIcon aria-hidden className="size-11 text-[#9a92a7]" />
      )}
      {children}
    </span>
  )
}
