'use client'
import { useState, useEffect } from 'react'
import Check from 'lucide-react/icons/check'
import { AdminPagination } from '@9z/admin-server/pagination'
import { Badge } from '@9z/ui-shared/badge'
import { Button } from '@9z/ui-shared/button'
import { Checkbox } from '@9z/ui-shared/checkbox'
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogHeader, DialogFooter } from '@9z/ui-shared/dialog'
import { Field, FieldLabel, FieldDescription, FieldSet, FieldLegend } from '@9z/ui-shared/field'
import { Spinner } from '@9z/ui-shared/spinner'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@9z/ui-shared/tabs'
import { permissions, permissionKeys, type Permission } from '../protocol/permissions.js'
import { projectPath } from '../protocol/routes.js'
import type { List, Member, Group } from '../protocol/views.js'
import { Confirm, SearchBox } from './controls.js'
import { request, message, RequestError } from './request.js'

type Matches = { items: Member[]; after?: string | null }

function memberLabel({ nickname, email, userId }: Member) {
  const account = email ?? userId
  return nickname ? `${nickname}（${account}）` : account
}

function MemberIdentity({ member, compact }: { member: Member; compact?: boolean }) {
  const { nickname, email, userId } = member
  const name = nickname || email || userId
  return (
    <span className="flex min-w-0 flex-col text-left wrap-anywhere">
      <span className={compact ? 'truncate' : undefined} title={name}>
        {name}
      </span>
      {nickname && email && (
        <span className="text-xs font-normal text-muted-foreground">
          <span className={compact ? 'block truncate' : undefined} title={email}>
            {email}
          </span>
        </span>
      )}
    </span>
  )
}

export function Members({ group, close }: { group: Group; close: () => void }) {
  const [keyword, setKeyword] = useState('')
  const [tab, setTab] = useState('admins')
  const [page, setPage] = useState(1)
  const [cursors, setCursors] = useState<string[]>([])
  const [result, setResult] = useState<List<Member> | Matches>()
  const [selected, setSelected] = useState<Member>()
  const [values, setValues] = useState<Permission[]>([])
  const [busy, setBusy] = useState(false)
  const after = result && 'after' in result ? result.after : undefined
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [revoke, setRevoke] = useState(false)
  const [discard, setDiscard] = useState<Member | null>()
  const projectId = group.id
  const query = keyword.trim()
  const assigned = !query && tab === 'assigned'
  const dirty = !!selected && permissionKeys.some(key => values.includes(key) !== selected.permissions.includes(key))
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    setResult(undefined)
    setError('')
    const timer = window.setTimeout(
      () => {
        const pending = assigned
          ? request<List<Member>>('members/list', { projectId, page }, signal)
          : request<Matches>(
              'members/search',
              { projectId, keyword: query || undefined, after: cursors.at(-1) },
              signal,
            )
        pending
          .then(next => {
            if (signal.aborted) return
            if ('total' in next) {
              const last = Math.max(1, Math.ceil(next.total / next.size))
              if (page > last) return setPage(last)
            }
            setResult(next)
          })
          .catch(e => {
            if (!signal.aborted) setError(message(e))
          })
      },
      query ? 200 : 0,
    )
    return () => {
      controller.abort()
      window.clearTimeout(timer)
    }
  }, [assigned, query, page, cursors, projectId])
  function select(member: Member | null) {
    if (!member) {
      close()
      return
    }
    setSelected(member)
    setValues(member.permissions)
    setNotice('')
  }
  function choose(member: Member | null) {
    if (busy) return
    if (dirty) setDiscard(member)
    else select(member)
  }
  function toggle(key: Permission, on: boolean) {
    if (!on && key === 'read') {
      setValues([])
      return
    }
    setValues(permissionKeys.filter(k => (k === key ? on : values.includes(k))))
  }
  function refresh() {
    setCursors(current => [...current])
  }
  async function save(next: Permission[]) {
    if (!selected || busy) return
    setBusy(true)
    setNotice('')
    setError('')
    try {
      const saved = await request<Permission[]>('members/save', {
        projectId,
        userId: selected.userId,
        permissions: next,
      })
      setSelected({ ...selected, permissions: saved })
      setValues(saved)
      setNotice(saved.length ? '已保存该账号的组内权限。' : '已撤销该账号的组内权限。')
      refresh()
    } catch (e) {
      if (e instanceof RequestError && e.status === 404) {
        setSelected(undefined)
        setNotice(message(e))
        setPage(1)
        setCursors([])
      } else setError(message(e))
    } finally {
      setBusy(false)
    }
  }
  const members = (
    <div className="grid max-h-48 min-w-0 content-start gap-1 overflow-y-auto sm:max-h-72">
      {!result && !error && <Spinner />}
      {result && !result.items.length && (
        <p className="py-3 text-sm text-muted-foreground">
          {query ? '没有匹配的管理员' : assigned ? '暂无已授权管理员' : '暂无管理员'}
        </p>
      )}
      {result?.items.map(member => {
        const active = selected?.userId === member.userId
        return (
          <Button
            className="h-auto min-w-0 justify-start px-3 py-2"
            variant={active ? 'secondary' : 'ghost'}
            aria-pressed={active}
            key={member.userId}
            disabled={busy}
            onClick={() => choose(member)}
          >
            <MemberIdentity member={member} compact />
            <span className="ml-auto flex items-center gap-2">
              {!assigned && member.permissions.length > 0 && <Badge variant="outline">已授权</Badge>}
              {active && <Check aria-hidden />}
            </span>
          </Button>
        )
      })}
    </div>
  )
  return (
    <Dialog open onOpenChange={open => !open && choose(null)}>
      <DialogContent data-ui-theme="control" className="max-h-[92dvh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="wrap-anywhere">成员权限 · {group.name}</DialogTitle>
          <DialogDescription className="wrap-anywhere">
            {projectPath(group.slug)} · 仅管理员可使用组内授权。降级后保留，重新提升后恢复。
          </DialogDescription>
        </DialogHeader>
        <div className="grid min-w-0 gap-5 sm:grid-cols-2">
          <div className="grid min-w-0 content-start gap-2">
            <SearchBox
              wide
              label="搜索管理员昵称或邮箱"
              value={keyword}
              onChange={value => {
                setKeyword(value)
                setPage(1)
                setCursors([])
              }}
            />
            {query ? (
              <>
                <p className="text-xs text-muted-foreground">搜索结果</p>
                {members}
              </>
            ) : (
              <Tabs
                value={tab}
                onValueChange={value => {
                  setTab(value)
                  setPage(1)
                  setCursors([])
                }}
                className="min-w-0"
              >
                <TabsList className="w-full" aria-label="账号范围">
                  <TabsTrigger value="admins">全部管理员</TabsTrigger>
                  <TabsTrigger value="assigned">已授权管理员</TabsTrigger>
                </TabsList>
                <TabsContent value={tab} className="min-w-0">
                  {members}
                </TabsContent>
              </Tabs>
            )}
            {assigned && result && 'total' in result && result.total > result.size && (
              <AdminPagination
                label="成员分页"
                page={result.page}
                pageSize={result.size}
                total={result.total}
                onPageChange={setPage}
              />
            )}
            {!assigned && (!!cursors.length || after) && (
              <div className="flex gap-2">
                {!!cursors.length && (
                  <Button size="sm" variant="outline" onClick={() => setCursors(cursors.slice(0, -1))}>
                    上一页
                  </Button>
                )}
                {after && (
                  <Button size="sm" variant="outline" onClick={() => setCursors([...cursors, after])}>
                    下一页
                  </Button>
                )}
              </div>
            )}
          </div>
          {selected ? (
            <FieldSet className="min-w-0 gap-3" disabled={busy}>
              <FieldLegend className="mb-1 max-w-full">
                <MemberIdentity member={selected} />
              </FieldLegend>
              {permissionKeys.map(key => (
                <Field key={key} orientation="horizontal">
                  <Checkbox
                    id={`grant-${key}`}
                    checked={values.includes(key)}
                    disabled={busy || (key !== 'read' && !values.includes('read'))}
                    onCheckedChange={checked => toggle(key, checked === true)}
                  />
                  <FieldLabel htmlFor={`grant-${key}`}>{permissions[key]}</FieldLabel>
                </Field>
              ))}
              <FieldDescription>修改或删除已启用内容还需启停权限。删除仅限资源和空分类。</FieldDescription>
            </FieldSet>
          ) : (
            <p className="self-center text-center text-sm text-muted-foreground">请选择要授权的管理员</p>
          )}
        </div>
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}{' '}
            <Button size="sm" variant="link" onClick={refresh}>
              重新读取
            </Button>
          </p>
        )}
        {notice && (
          <p role="status" className="text-sm">
            {notice}
          </p>
        )}
        <DialogFooter className="flex-col">
          <Button variant="outline" disabled={busy} onClick={() => choose(null)}>
            关闭
          </Button>
          <Button disabled={busy || !dirty} onClick={() => (values.length ? void save(values) : setRevoke(true))}>
            保存权限
          </Button>
          {!!selected?.permissions.length && (
            <Button
              variant="outline"
              className="text-destructive hover:text-destructive"
              disabled={busy}
              onClick={() => setRevoke(true)}
            >
              撤销权限
            </Button>
          )}
        </DialogFooter>
        {revoke && selected && (
          <Confirm
            title="撤销全部组内权限？"
            text={`${memberLabel(selected)} 将失去「${group.name}」的全部权限，其他大组不受影响。`}
            accept="确认撤销"
            close={() => setRevoke(false)}
            run={() => void save([])}
          />
        )}
        {discard !== undefined && (
          <Confirm
            title="放弃未保存的权限更改？"
            text="已保存的权限将保持不变。"
            accept="放弃更改"
            close={() => setDiscard(undefined)}
            run={() => select(discard)}
          />
        )}
      </DialogContent>
    </Dialog>
  )
}
