import { cn } from 'cn'

export function mergeClassName<State>(classes: string, className?: string | ((state: State) => string | undefined)) {
  return typeof className === 'function' ? (state: State) => cn(classes, className(state)) : cn(classes, className)
}
