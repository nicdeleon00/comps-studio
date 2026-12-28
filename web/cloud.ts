import { useEffect, useRef, useState } from 'react'
import type { Book, Lot } from './model.ts'
import { parseBook } from './model.ts'

const base = 'https://fnjndkycbkfbzosqqswa.supabase.co'
const apikey = 'sb_publishable_hs7vVGS4xuL8N2teLuioGA_CH_5Teyp'
const cacheKey = 'studio.session.1'
type Session = {
  access_token: string
  refresh_token: string
  expires_at: number
  user: { id: string; email: string }
}
export type Card = Pick<Lot, 'id' | 'product' | 'variant' | 'grade' | 'condition' | 'binder'>
type Friend = { code: string; status: 'sent' | 'received' | 'friends'; cards: Card[] }
type Swap = {
  id: string
  code: string
  outgoing: boolean
  give: Card
  take: Card
  confirmed: boolean
  stage: 'proposed' | 'accepted' | 'cancelled' | 'completed'
}
type Snapshot = { rev: number; code: string; book: Book; shared: string[]; friends: Friend[]; trades: Swap[] }
type State = { session: Session; snap: Snapshot; pending?: string; conflict?: Snapshot }
export const canRegister =
  (import.meta as ImportMeta & { env: Record<string, string> }).env.VITE_STUDIO_EMAIL === 'verified'
async function post(path: string, body: unknown, token?: string, method = 'POST') {
  const response = await fetch(base + path, {
    method,
    credentials: 'omit',
    redirect: 'error',
    cache: 'no-store',
    signal: AbortSignal.timeout(18000),
    headers: {
      'Content-Type': 'application/json',
      apikey,
      ...(token ? { Authorization: 'Bearer ' + token } : {}),
    },
    body: JSON.stringify(body),
  })
  if (response.status === 204) return
  const raw = await response.text()
  const data = raw ? JSON.parse(raw) : {}
  if (!response.ok) throw Error(data.message || data.msg || data.error_description || 'Please sign in again.')
  return data
}
export async function recovery(email: string, code?: string, password?: string) {
  if (!canRegister) throw Error('Email delivery is paused.')
  if (!code) return post('/auth/v1/recover', { email })
  const verified = await post('/auth/v1/verify', { email, token: code, type: 'recovery' })
  if (!verified?.access_token || verified.user?.email?.toLowerCase() !== email.toLowerCase())
    throw Error('Invalid code.')
  try {
    await post('/auth/v1/user', { password }, verified.access_token, 'PUT')
  } finally {
    await post('/auth/v1/logout?scope=local', {}, verified.access_token).catch(() => {})
  }
}
async function rpc(session: Session, action: string, args: object = {}): Promise<Snapshot> {
  const data = await post('/rest/v1/rpc/studio_run', { action, args }, session.access_token)
  parseBook(JSON.stringify(data.book))
  return data
}
function restore(): State | undefined {
  try {
    const raw = sessionStorage.getItem(cacheKey)
    if (raw) {
      const saved: State = JSON.parse(raw)
      parseBook(JSON.stringify(saved.snap.book))
      return saved
    }
  } catch {}
}
export function useCloud() {
  const [value, set] = useState(restore)
  const current = useRef(value),
    lock = useRef(false)
  const [busy, setBusy] = useState(false),
    [error, issue] = useState('')
  function commit(next: State) {
    sessionStorage.setItem(cacheKey, JSON.stringify(next))
    current.current = next
    set(next)
  }
  function queue(book: Book) {
    const s = current.current
    if (!s || s.conflict || s.snap.book !== value?.snap.book)
      throw Error('Library changed. Reopen this card.')
    commit({ ...s, snap: { ...s.snap, book }, pending: crypto.randomUUID() })
    issue('')
  }
  async function run(action = 'read', args: object = {}, quiet = false) {
    const start = current.current
    if (!start || lock.current || start.conflict) return
    if (action !== 'read' && start.pending) {
      issue('Sync pending edits first.')
      return
    }
    lock.current = true
    if (!quiet) setBusy(true)
    try {
      let session = start.session
      if (session.expires_at * 1000 < Date.now() + 60000) {
        session = await post('/auth/v1/token?grant_type=refresh_token', {
          refresh_token: session.refresh_token,
        })
        if (!current.current) return
        commit({ ...current.current, session })
      }
      const pending = start.pending
      let result: Snapshot
      try {
        result = await rpc(
          session,
          pending ? 'save' : action,
          pending ? { book: start.snap.book, rev: start.snap.rev, op: pending } : args,
        )
      } catch (e) {
        if (!(e instanceof Error) || e.message !== 'Version conflict') throw e
        const remote = await rpc(session, 'read')
        if (current.current) commit({ ...current.current, conflict: remote })
        return
      }
      const latest = current.current
      if (!latest) return
      if (latest.pending !== pending) {
        if (result.rev === start.snap.rev + (pending ? 1 : 0))
          commit({ ...latest, snap: { ...result, book: latest.snap.book } })
        else commit({ ...latest, conflict: result })
      } else commit({ session, snap: result })
      issue('')
    } catch (e) {
      issue(
        e instanceof Error && !(e instanceof TypeError)
          ? e.message
          : 'Offline. Changes stay in this tab until synced.',
      )
    } finally {
      lock.current = false
      setBusy(false)
    }
  }
  async function login(email: string, password: string, register = false) {
    if (lock.current) return
    setBusy(true)
    lock.current = true
    issue('')
    try {
      if (register) {
        if (!canRegister) throw Error('Registration is paused.')
        await post('/auth/v1/signup', { email, password })
        issue('Confirm your email, then sign in.')
        return
      }
      const session: Session = await post('/auth/v1/token?grant_type=password', { email, password })
      const snap = await rpc(session, 'read')
      if (current.current?.pending) {
        if (current.current.session.user.id !== session.user.id)
          throw Error('Sign back in with the same account to sync your pending edits.')
        commit({ ...current.current, session })
      } else commit({ session, snap })
    } catch (e) {
      issue(e instanceof Error ? e.message : 'Sign-in unavailable.')
    } finally {
      lock.current = false
      setBusy(false)
    }
  }
  function logout() {
    const state = current.current
    if (!state || state.pending) return
    current.current = undefined
    set(undefined)
    issue('')
    sessionStorage.removeItem(cacheKey)
    void post('/auth/v1/logout?scope=local', {}, state.session.access_token).catch(() => {})
  }
  function resolve(keepLocal: boolean) {
    const s = current.current
    if (!s?.conflict) return
    commit({
      session: s.session,
      snap: keepLocal ? { ...s.conflict, book: s.snap.book } : s.conflict,
      pending: keepLocal ? crypto.randomUUID() : undefined,
    })
  }
  useEffect(() => {
    if (!value) return
    const sync = () => {
      if (!document.hidden) void run('read', {}, true)
    }
    const t = setTimeout(sync, value.pending ? 350 : 5)
    const timer = setInterval(sync, 30000)
    window.addEventListener('online', sync)
    document.addEventListener('visibilitychange', sync)
    return () => {
      clearTimeout(t)
      clearInterval(timer)
      window.removeEventListener('online', sync)
      document.removeEventListener('visibilitychange', sync)
    }
  }, [value?.session.user.id, value?.pending, value?.conflict])
  useEffect(() => {
    if (!value?.pending) return
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault()
      e.returnValue = true
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [value?.pending])
  return { value, busy, error, login, logout, queue, run, resolve }
}
export type Cloud = ReturnType<typeof useCloud>
