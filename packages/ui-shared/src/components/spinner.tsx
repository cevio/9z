import { cn } from 'cn'

import Loader2Icon from 'lucide-react/icons/loader-circle'

function Spinner({
  className,
  icon: Icon = Loader2Icon,
  ...props
}: React.ComponentProps<'svg'> & { icon?: React.ComponentType<{ className?: string }> }) {
  return (
    <Icon
      data-slot="spinner"
      role="status"
      aria-label="加载中"
      className={cn('size-4 animate-spin', className)}
      {...props}
    />
  )
}

export { Spinner }
