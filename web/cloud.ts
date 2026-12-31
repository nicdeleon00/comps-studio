import { useEffect, useRef, useState } from 'react'
import type { Book, Lot } from './model.ts'
import { parseBook } from './model.ts'

import { inventory } from './host.ts'
const base = 'https://fnjndkycbkfbzosqqswa.supabase.co'
const apikey = 'sb_publishable_hs7vVGS4xuL8N2teLuioGA_CH_5Teyp'
const cacheKey = 'comps.studio.session.2'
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
  giving?:Card[]
  receiving?:Card[]
  give: Card
  take: Card
  confirmed: boolean
  stage: 'proposed' | 'accepted' | 'cancelled' | 'completed'
}
export type Mark={day:string;raw:number;graded:number;sealed:number;missing:number}
type Snapshot = { marks?:Mark[]; rev: number; code: string; book: Book; shared: string[]; friends: Friend[]; trades: Swap[] }
type State = { session: Session; snap: Snapshot; pending?: string; conflict?: Snapshot }
export const canRegister = true
async function post(path: string, body: unknown, token?: string) {
  const response = await fetch(base + path, {
    method: 'POST',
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
  const data = await response.json()
  if (!response.ok) throw Error(data.message || data.msg || data.error_description || 'Please sign in again.')
  return data
}
async function rpc(session: Session, action: string, args: object = {}): Promise<Snapshot> {
  const data = await post('/rest/v1/rpc/studio_run', { action, args:{...args,multi:true} }, session.access_token)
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
      return true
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
      if (register && !canRegister) throw Error('Registration is paused.')
      const session: Session = await post(
        register ? '/auth/v1/signup' : '/auth/v1/token?grant_type=password',
        { email, password },
      )
      if (register && !session?.access_token) {
        issue('Confirm your email, then sign in.')
        return
      }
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
    void (async () => {
      const device = localStorage.getItem('studio.dgDevice')
      if (device && location.protocol === 'https:') {
        try {
          const registration = await navigator.serviceWorker?.getRegistration()
          const sub = await registration?.pushManager.getSubscription()
          await sub?.unsubscribe()
          await fetch(inventory + '/stock/favorites', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: 'Bearer ' + state.session.access_token,
            },
            body: JSON.stringify({ device, subscription: null }),
            keepalive: true,
            signal: AbortSignal.timeout(5000),
          })
        } catch {}
      }
      await post('/auth/v1/logout?scope=local', {}, state.session.access_token)
    })().catch(() => {})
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

export async function lookupGrade(id:number){
  const account=restore()
  if(!account)throw Error('Sign in for a live grade check.')
  return await post('/functions/v1/grade-check',{id},account.session.access_token)
}
export const canCheckGrade=()=>!!sessionStorage.getItem(cacheKey)
