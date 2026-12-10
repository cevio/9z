'use client'

import type { VariantProps } from 'class-variance-authority'
import { cn } from 'cn'
import type { ComponentProps } from 'react'
import { buttonVariants } from './button.js'

export function ButtonLink({
  className,
  variant,
  size,
  ...props
}: ComponentProps<'a'> & VariantProps<typeof buttonVariants>) {
  return (
    <a
      data-slot="button-link"
      className={cn(buttonVariants({ variant, size }), 'no-underline', className)}
      {...props}
    />
  )
}
