'use client'
import Search from 'lucide-react/icons/search'
import { InputGroup, InputGroupInput, InputGroupAddon } from '@9z/ui-shared/input-group'
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogHeader,
  AlertDialogFooter,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogAction,
  AlertDialogCancel,
} from '@9z/ui-shared/alert-dialog'
import { Select, SelectValue, SelectContent, SelectGroup, SelectItem, SelectTrigger } from '@9z/ui-shared/select'
export function Pick({
  label,
  value,
  onChange,
  options,
  wide = false,
}: {
  label: string
  value: string
  onChange: (value: string) => void
  options: { id: string; name: string }[]
  wide?: boolean
}) {
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger aria-label={label} className={wide ? 'w-full' : 'max-w-full'}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent position="popper" data-ui-theme="control">
        <SelectGroup>
          {options.map(o => (
            <SelectItem key={o.id} value={o.id}>
              {o.name}
            </SelectItem>
          ))}
        </SelectGroup>
      </SelectContent>
    </Select>
  )
}
export function SearchBox({
  label,
  value,
  onChange,
  wide = false,
}: {
  label: string
  value: string
  onChange: (text: string) => void
  wide?: boolean
}) {
  return (
    <InputGroup className={wide ? 'w-full' : 'max-w-full sm:w-64'}>
      <InputGroupInput
        aria-label={label}
        placeholder={label}
        type="search"
        maxLength={80}
        value={value}
        onChange={e => onChange(e.target.value)}
      />
      <InputGroupAddon>
        <Search />
      </InputGroupAddon>
    </InputGroup>
  )
}
export function Confirm({
  title,
  text,
  accept,
  close,
  run,
  danger = true,
}: {
  title: string
  text: string
  accept: string
  close: () => void
  run: () => void
  danger?: boolean
}) {
  return (
    <AlertDialog open onOpenChange={open => !open && close()}>
      <AlertDialogContent data-ui-theme="control">
        <AlertDialogHeader>
          <AlertDialogTitle className="wrap-anywhere">{title}</AlertDialogTitle>
          <AlertDialogDescription className="wrap-anywhere">{text}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>取消</AlertDialogCancel>
          <AlertDialogAction variant={danger ? 'destructive' : 'default'} onClick={run}>
            {accept}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
