'use client'
import './resume.css'
import { Button } from '@9z/ui-shared/button'
export function Styles() {
  return null
}
export function Retry() {
  return <Button onClick={() => window.location.reload()}>重试</Button>
}
