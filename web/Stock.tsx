import {link} from './routes.ts'
import { pages, studio, inventory } from './host.ts'
import { useEffect, useState, useRef } from 'react'
import { LocateFixed, ChartNoAxesCombined, Star, Bell } from 'lucide-react'
import { Segments, useApp } from './ui.tsx'
type Item = {
  history?: [number, number][]
  upc: string
  name: string
  state?: {
    at: number
    count: number
    floor: number
    pending?: { at: number }
    rise?: { at: number; from: number }
  }
}
type Store = { id: number; address: string; zip: string; lat: number; lon: number; items: Item[] }
type EventRow = { at: number; store: number; items: string[] }
type Data = { backup?: boolean; at: number; stores: Store[]; events?: EventRow[]; startedAt?: number }
const central = 'America/Chicago'
const fullDay = new Intl.DateTimeFormat('en-US', { timeZone: central, month: 'short', day: 'numeric' })
const clock = new Intl.DateTimeFormat('en-US', { timeZone: central, hour: 'numeric', minute: '2-digit' })
function History({ data }: { data: Data }) {
  const [range, period] = useState('7'),
    [store, choose] = useState(0),
    [focus, select] = useState('')
  const now = Date.now()
  const today = fullDay.format(now)
  // Anchor at midday Central before walking across daylight saving transitions.
  const anchor = Date.parse(
    new Intl.DateTimeFormat('sv-SE', { timeZone: central }).format(now) + 'T18:00:00Z',
  )
  const days = Array.from({ length: Number(range) }, (_, i) => {
    const day = fullDay.format(anchor - (Number(range) - 1 - i) * 86400000)
    return {
      day,
      events: (data.events || []).filter(
        (e) => (!store || e.store === store) && fullDay.format(e.at) === day,
      ),
    }
  })
  const total = days.reduce((sum, d) => sum + d.events.length, 0)
  const max = Math.max(1, ...days.map((d) => d.events.length))
  const current =
    days.find((d) => d.day === focus) ?? days.filter((d) => d.events.length).at(-1) ?? days.at(-1)!
  return (
    <article className="restockGraph">
      <div className="graphHead">
        <h2>Restock history</h2>
        <Segments
          items={[
            ['7', '7D'],
            ['30', '30D'],
          ]}
          value={range}
          set={(r) => {
            period(r)
            select('')
          }}
        />
      </div>
      <div className="graphHead">
        <span>
          <b>{total}</b> likely {total === 1 ? 'restock' : 'restocks'}
        </span>
        <select
          aria-label="Chart store"
          value={store}
          onChange={(e) => {
            choose(Number(e.target.value))
            select('')
          }}
        >
          <option value={0}>All stores</option>
          {data.stores.map((s) => (
            <option key={s.id} value={s.id}>
              {s.address}
            </option>
          ))}
        </select>
      </div>
      <div className="bars">
        {days.map(({ day, events }, i) => (
          <button
            key={range+day}
            onFocus={()=>select(day)}
            onKeyDown={e=>{
              if(e.key==='ArrowRight'||e.key==='ArrowLeft'){
                e.preventDefault()
                const next=e.key==='ArrowRight'?e.currentTarget.nextElementSibling:e.currentTarget.previousElementSibling
                if(next instanceof HTMLButtonElement)next.focus()
              }
            }}
            title={day + ' · ' + events.length}
            aria-label={day + ', ' + events.length + ' likely restocks'}
            aria-pressed={current.day === day}
            onClick={() => select(day)}
          >
            <i style={{ height: events.length ? (80 * events.length) / max + '%' : '2px' }}>
              {!!events.length && <strong>{events.length}</strong>}
            </i>
            {(range === '7' || i === 0 || i === 29 || i % 6 === 0) && (
              <small>{range === '7' ? day.split(' ')[1] : day}</small>
            )}
          </button>
        ))}
      </div>
      <div className="eventList" aria-live="polite">
        <b>{current.day === today ? 'Today' : current.day}</b>
        {current.events.length === 0
          ? total
            ? ' · No recorded increases'
            : ' · Waiting for a sustained increase'
          : current.events.map((e) => {
              const shop = data.stores.find((s) => s.id === e.store)
              return (
                <div key={e.at + '-' + e.store}>
                  <time>{clock.format(e.at)}</time> {shop?.address} ·{' '}
                  {shop?.items
                    .filter((i) => e.items.includes(i.upc))
                    .map((i) => i.name)
                    .join(', ')}
                </div>
              )
            })}
      </div>
      <small>
        Tracking since {fullDay.format(data.startedAt || data.at)} · One event per store per check · Central
        time
      </small>
    </article>
  )
}
const hour = 3600000
function status({ state: s }: Item, now: number) {
  if (!s || now - s.at > 3 * hour) return 'Stale'
  if (!s.count) return 'Out'
  if (s.rise && now - s.rise.at <= 6 * hour) return 'Likely restock'
  if (s.count <= s.floor) return 'Usual count'
  if (s.pending) return 'Checking rise'
  return 'Reported'
}

type Area = {
  zip: string
  city: string
  state: string
  lat: number
  lon: number
  partial: boolean
  stores: Store[]
}
type ShopResult = { backup?: boolean; shop: Store; events: EventRow[] }
const origin = inventory
// The public core feed is read-only. Never infer a new restock from a single recovery sample.
async function backupCounts(data: Data | ShopResult, signal: AbortSignal) {
  data.backup = true
  try {
    const response = await fetch('https://fnjndkycbkfbzosqqswa.supabase.co/rest/v1/studio_dg_counts?select=at_ms,counts&id=eq.1', {
      headers: { apikey: 'sb_publishable_hs7vVGS4xuL8N2teLuioGA_CH_5Teyp' },
      signal: AbortSignal.any([signal, AbortSignal.timeout(6000)]),
      credentials: 'omit', redirect: 'error', cache: 'no-store',
    })
    if (!response.ok) return
    const [{ at_ms: at, counts }] = await response.json()
    if (!Number.isSafeInteger(at) || at > Date.now() + 60000 || Date.now() - at > 3 * hour) return
    for (const store of 'stores' in data ? data.stores : [data.shop]) {
      for (const item of store.items) {
        const count = counts[store.id + ':' + item.upc]
        if (!Number.isSafeInteger(count) || count < 0 || count > 9999 || at <= (item.state?.at ?? 0)) continue
        item.state = { at, count, floor: item.state?.floor ?? 0 }
        if (item.history && at > (item.history.at(-1)?.[0] ?? 0)) item.history.push([at, count])
        if ('at' in data) data.at = Math.max(data.at, at)
      }
    }
  } catch { /* Keep timestamped snapshots available during an outage. */ }
}
async function request<T>(path: string, signal: AbortSignal): Promise<T> {
  let r: Response
  try {
    r = await fetch(origin + path, { signal: pages ? AbortSignal.any([signal, AbortSignal.timeout(18000)]) : signal, cache: 'no-store' })
    if (r.status >= 500) throw Error('Store service unavailable')
  } catch (error) {
    if (!pages || signal.aborted) throw error
    const store = new URL(path, studio).searchParams.get('id')
    if (path === '/feed/stock.json') r = await fetch('./feed/stock.json', { signal })
    else if (path.startsWith('/stock/store?') && store && /^\d+$/.test(store))
      r = await fetch('./feed/store-' + store + '.json', { signal })
    else throw Error('ZIP search is temporarily unavailable.')
    if (r.ok) {
      const data = await r.json()
      await backupCounts(data, signal)
      return data
    }
  }
  if (!r.ok)
    throw Error(
      r.status === 400
        ? 'Enter a valid five-digit US ZIP code.'
        : 'Couldn’t reach the store directory. Try again.',
    )
  return await r.json()
}
function ShopDetail({
  result,
  back,
  initial,
  favorites,
}: {
  result: ShopResult
  back: () => void
  initial?: string
  favorites: ReturnType<typeof useFavorites>
}) {
  const { shop, events } = result
  const [upc, pick] = useState(
    shop.items.find((i) => i.upc === initial)?.upc ??
      shop.items.find((i) => i.history?.length)?.upc ??
      shop.items[0].upc,
  )
  function chooseProduct(id: string) {
    pick(id)
    select(undefined)
    history.replaceState(history.state, '', link('stock/' + shop.id + '/' + id))
  }
  const [days, range] = useState('1')
  const active = shop.items.find((i) => i.upc === upc)!
  const samples = active.history || []
  const last = samples.at(-1)
  const [selected, select] = useState<number>()
  const now = Date.now()
  const points = samples.filter(([at]) => at >= now - Number(days) * 24 * hour)
  const max = Math.max(2, ...points.map((p) => p[1]))
  const start = now - Number(days) * 24 * hour
  const x = (t: number) => 12 + (576 * (t - start)) / (now - start)
  const y = (count: number) => 156 - (132 * count) / max
  const point = points.find((p) => p[0] === selected) ?? points.at(-1)
  const short = (ms: number) =>
    new Date(ms).toLocaleString('en-US', {
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    })
  return (
    <section className="stock">
      <button className="link" onClick={back}>
        ← Local stock
      </button>
      {result.backup && <small>Backup feed · History may have gaps.</small>}
      <p className="eyebrow">
        Dollar General · #{shop.id} · {shop.zip}
      </p>
      <div className="favLine">
        <h1>{shop.address}</h1>
        {favorites.star(shop)}
      </div>
      {favorites.message && <p role="status">{favorites.message}</p>}
      <article className="restockGraph">
        <div className="graphHead">
          <h2>Inventory history</h2>
          <Segments
            items={[
              ['1', '24H'],
              ['7', '7D'],
              ['14', '14D'],
            ]}
            value={days}
            set={range}
          />
        </div>
        <div className="stockChoices" role="group" aria-label="Product">
          {shop.items.map(i=><button key={i.upc} aria-pressed={upc===i.upc} onClick={()=>chooseProduct(i.upc)}>{i.name}<b>{i.history?.at(-1)?.[1]??'—'}</b></button>)}
        </div>
        <strong>{active.name}</strong>
        <div className="graphHead">
          <span>
            <b>{point?.[1] ?? '—'}</b> reported
          </span>{' '}
          {point && short(point[0])}
        </div>
        <svg
          className="stockLine" key={days+upc} tabIndex={0}
          onKeyDown={e=>{
            if(!points.length||!['ArrowLeft','ArrowRight'].includes(e.key))return
            e.preventDefault()
            const i=points.findIndex(t=>t[0]===point?.[0])
            select(points[Math.max(0,Math.min(points.length-1,i+(e.key==='ArrowLeft'?-1:1)))][0])
          }}
          viewBox="0 0 600 175"
          role="img"
          aria-label={active.name + ' reported units over time'}
          onPointerMove={(e) => {
            const rect = e.currentTarget.getBoundingClientRect()
            const px = ((e.clientX - rect.left) * 600) / rect.width
            if (points.length)
              select(points.reduce((a, b) => (Math.abs(x(b[0]) - px) < Math.abs(x(a[0]) - px) ? b : a))[0])
          }}
          onPointerDown={e=>{
            const rect=e.currentTarget.getBoundingClientRect()
            const px=(e.clientX-rect.left)*600/rect.width
            if(points.length)select(points.reduce((a,b)=>Math.abs(x(b[0])-px)<Math.abs(x(a[0])-px)?b:a)[0])
          }}
          onPointerLeave={e=>{if(e.pointerType==='mouse')select(undefined)}}
        >
          {[0, 0.5, 1].map((v) => (
            <path d={'M12 ' + y(max * v) + 'H588'} key={v} stroke="var(--line)" />
          ))}
          {point&&<line x1={x(point[0])} x2={x(point[0])} y1="10" y2="156" stroke="var(--sub)" strokeDasharray="4 5"/>}
          <text x="12" y="16" fill="var(--sub)" fontSize="15">{max} units</text>
          <path
            d={points
              .map(
                ([at, n], i) =>
                  (!i || at - points[i - 1][0] > 4 * hour ? 'M' + x(at) + ' ' : 'H' + x(at) + ' V') + y(n),
              )
              .join(' ')}
            fill="none"
            stroke="var(--orange)"
            strokeWidth={3}
          />
          {points.map(([at, n]) => (
            <circle key={at} cx={x(at)} cy={y(n)} r={point?.[0] === at ? 6 : 2.5} fill="var(--orange)" />
          ))}
        </svg>
        <div className="graphHead">
          <small>{short(start)}</small>
          <small>Now</small>
        </div>
        {last ? (
          <small>
            First available reading {short(samples[0][0])} · {points.length} checks in view. Gaps over four
            hours are left blank.
          </small>
        ) : (
          <small>No readings for this product yet.</small>
        )}
        <details>
          <summary>View readings</summary>
          {[...points].reverse().map(([t, n]) => (
            <div key={t}>
              {short(t)} · {n} units
            </div>
          ))}
        </details>
      </article>
      <h2>Products at this store</h2>
      <p>Choose a product to see its readings above.</p>
      <div className="productTrends">
        {shop.items.map((item) => {
          const readings = (item.history || []).filter(([at]) => at >= start)
          const peak = Math.max(1, ...readings.map((r) => r[1]))
          const px = (t: number) => 4 + ((t - start) / (now - start)) * 124
          const py = (q: number) => 31 - (q / peak) * 26
          return (
            <button
              key={item.upc}
              aria-pressed={item.upc === upc}
              onClick={() => {
                chooseProduct(item.upc)
                document.querySelector('.stock .restockGraph')?.scrollIntoView({ block: 'start' })
              }}
            >
              <span>
                {item.name}
                <small>{readings.length} checks</small>
              </span>
              <svg viewBox="0 0 132 36" aria-hidden="true">
                <path
                  d={readings
                    .map(
                      ([t, q], i) =>
                        (!i || t - readings[i - 1][0] > 4 * hour ? 'M' + px(t) + ' ' : 'H' + px(t) + ' V') +
                        py(q),
                    )
                    .join(' ')}
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={2}
                />
                {readings.map(([t, q]) => (
                  <circle key={t} cx={px(t)} cy={py(q)} r={1.8} fill="currentColor" />
                ))}
              </svg>
              <b>{readings.at(-1)?.[1] ?? '—'}</b>
            </button>
          )
        })}
      </div>
      <History
        data={{
          at: now,
          events,
          stores: [shop],
          startedAt: Math.min(now, ...shop.items.map((i) => i.history?.[0]?.[0] ?? now)),
        }}
      />
    </section>
  )
}

type Saved = { stores: Store[]; enabled: boolean }
type FavoriteProps = { token?: string; owner?: string; storeId?: string; product?: string }
async function around(pos:number[],radius:number,signal:AbortSignal):Promise<Area>{
  const rows:number[][]=window.compsBundle?JSON.parse(document.getElementById('./feed/near.json')!.textContent!):
    await (await fetch('./feed/near.json',{signal})).json()
  const [lat,lon]=pos, scale=Math.cos(lat*Math.PI/180)
  const stores=rows.filter(r=>Math.abs(r[2]-lat)<0.4).map(([id,postal,a,b])=>({
    id,zip:String(postal).padStart(5,'0'),lat:a,lon:b,address:'',items:[],
    distance:69*Math.hypot(a-lat,(b-lon)*scale)
  })).filter(s=>s.distance<=radius).sort((a,b)=>a.distance-b.distance)
  return {city:'Near you',state:'',zip:'',lat,lon,partial:false,stores}
}
function useFavorites(token?: string) {
  const { panel } = useApp()
  const [saved, update] = useState<Saved>({ stores: [], enabled: false })
  const [working, setWorking] = useState(false)
  const [message, say] = useState('')
  const [key, setKey] = useState('')
  const [device] = useState(() => {
    let id = localStorage.getItem('studio.dgDevice')
    if (!id) {
      id = crypto.randomUUID()
      localStorage.setItem('studio.dgDevice', id)
    }
    return id
  })
  const supported =
    location.protocol === 'https:' &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window
  async function change(args: Record<string, unknown> = {}, notice = '') {
    if (!token) {
      panel('account')
      return
    }
    setWorking(true)
    say('')
    try {
      const response = await fetch(inventory + '/stock/favorites', {
        method: 'POST',
        redirect: 'error',
        headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(20000),
        body: JSON.stringify({ ...args, device }),
      })
      if (!response.ok)
        throw Error(
          response.status === 401
            ? 'Sign in again to sync favorites.'
            : 'Couldn’t sync favorites. Try again.',
        )
      const next: Saved = await response.json()
      update(next)
      say(notice)
    } catch (e) {
      say(e instanceof Error ? e.message : 'Couldn’t sync favorites.')
    } finally {
      setWorking(false)
    }
  }
  useEffect(() => {
    if (!token || location.protocol === 'file:') return
    void change()
    if (supported) {
      void Promise.all([
        navigator.serviceWorker.register('./stock-worker.js'),
        fetch(inventory + '/stock/key').then((r) => r.json()),
      ])
        .then(([, v]) => setKey(v.key))
        .catch(() => say('Alerts unavailable on this browser.'))
    }
  }, [token])
  async function alerts() {
    if (!token) return panel('account')
    setWorking(true)
    say('')
    try {
      if (!saved.enabled && (await Notification.requestPermission()) !== 'granted') {
        say('Allow notifications for Comps in your device settings.')
        return
      }
      const registration = await navigator.serviceWorker.ready
      let sub = await registration.pushManager.getSubscription()
      if (saved.enabled) {
        await sub?.unsubscribe()
        await change({ subscription: null }, 'Alerts off on this device.')
      } else {
        sub ??= await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key })
        await change({ subscription: sub.toJSON() }, 'Alerts on for your favorites.')
      }
    } catch {
      say('Couldn’t change notifications. Check permissions and try again.')
    } finally {
      setWorking(false)
    }
  }
  function star(s: Store) {
    const on = saved.stores.some((t) => t.id === s.id)
    const label = (on ? 'Remove favorite ' : 'Favorite ') + s.address
    return (
      <button
        className="storeStar"
        title={label}
        aria-label={label}
        aria-pressed={on}
        disabled={working}
        onClick={() =>
          change(
            { store: s.id, favorite: !on },
            on ? 'Removed from favorites.' : 'Saved. Tracking continues until you remove this store.',
          )
        }
      >
        <Star size={20} fill={on ? 'currentColor' : 'none'} />
      </button>
    )
  }
  const controls = (
    <section className="favControls">
      <div className="favLine">
        <strong>
          <Star size={16} /> Favorite stores{token ? ' · ' + saved.stores.length : ''}
        </strong>
        {!token ? (
          <button className="link" onClick={() => panel('account')}>
            Sign in to save
          </button>
        ) : supported && (saved.stores.length > 0 || saved.enabled) ? (
          <button className="secondary" disabled={working || !key} onClick={alerts}>
            <Bell size={15} />
            {saved.enabled ? 'Turn off alerts' : 'Enable alerts'}
          </button>
        ) : null}
      </div>
      <small>
        {!saved.stores.length
          ? 'Star a store to track it across ZIP searches without an expiration date.'
          : 'A likely restock needs two readings above the usual count. Shelf stock can differ.'}
      </small>
      {token && !supported && (
        <small>
          On iPhone, open Comps in Safari, choose Share → Add to Home Screen, then open the saved app and sign
          in for alerts.
        </small>
      )}
      {message && <p role="status">{message}</p>}
      {saved.stores.length > 0 && (
        <div className="favoriteList">
          {saved.stores.map((s) => (
            <div key={s.id}>
              <a href={link('stock/' + s.id)}>
                {s.address} <small>#{s.id}</small>
              </a>
              {star(s)}
            </div>
          ))}
        </div>
      )}
    </section>
  )
  return { controls, star, message }
}

export function Stock({ token, storeId, product }: FavoriteProps) {
  const favorites = useFavorites(token)
  const { go } = useApp()
  const [search, edit] = useState(() => localStorage.getItem('stock.zip') || '76134')
  const [zip, setZip] = useState(search)
  const [radius, change] = useState(localStorage.getItem('stock.radius') === '25' ? '25' : '10')
  const [limit, more] = useState(8)
  const [area, setArea] = useState<Area>()
  const [data, set] = useState<Data>(),
    [err, error] = useState(''),
    [mode, filter] = useState('all')
  const locationAttempt=useRef(0)
  const [pos, locate] = useState<number[]>(),
    [issue, message] = useState('')
  const [now, tick] = useState(Date.now)
  const [busy, loading] = useState(false)
  const [progress, report] = useState('')
  const [reload, bump] = useState(0)
  const [detail, open] = useState<ShopResult>()
  const [detailError, detailIssue] = useState('')
  useEffect(() => {
    if (!storeId) {
      open(undefined)
      detailIssue('')
      return
    }
    const ctl = new AbortController()
    detailIssue('')
    const load = () =>
      request<ShopResult>('/stock/store?id=' + encodeURIComponent(storeId) + '&zip=' + zip, ctl.signal)
        .then((result) => {
          if (!ctl.signal.aborted) {
            open(result)
            detailIssue('')
          }
        })
        .catch(() => {
          if (!ctl.signal.aborted) detailIssue('Couldn’t load this store. Try searching its ZIP again.')
        })
    void load()
    const timer = setInterval(load, 300000)
    return () => {
      ctl.abort()
      clearInterval(timer)
    }
  }, [storeId, zip])
  useEffect(() => {
    const ctl = new AbortController()
    let first = true
    const signal = ctl.signal
    let running = false
    async function load() {
      if (running || signal.aborted) return
      running = true
      tick(Date.now())
      loading(true)
      report('')
      try {
        if (!pos && zip === '76134' && radius === '10' && !reload) {
          const d = await request<Data>('/feed/stock.json', signal)
          if (!d.at || !d.stores.length) throw Error('Couldn’t load inventory.')
          set(d)
          setArea(undefined)
          error('')
          return
        }
        const a = pos ? await around(pos,Number(radius),signal) : await request<Area>('/stock/area?zip=' + zip + '&miles=' + radius, signal)
        if (signal.aborted) return
        const list = a.stores.slice(0, limit)
        let cursor = 0
        const found: ShopResult[] = []
        const display = () => {
          const times = found.flatMap((r) => r.shop.items.map((i) => i.state?.at || 0))
          setArea(a)
          set({
            at: Math.max(0, ...times),
            stores: found.map((r) => r.shop),
            events: found.flatMap((r) => r.events).sort((a, b) => a.at - b.at),
            startedAt: Math.min(
              Date.now(),
              ...found.flatMap((r) => r.shop.items.map((i) => i.history?.[0]?.[0] ?? Date.now())),
            ),
          })
        }
        async function next() {
          while (cursor < list.length && !signal.aborted) {
            const store = list[cursor++]
            try {
              const result = await request<ShopResult>('/stock/store?zip=' + (pos?store.zip:zip) + '&id=' + store.id, signal)
              if (signal.aborted) return
              found.push(result)
              report(found.length + ' of ' + list.length)
              if (first && limit === 8) display()
            } catch {}
          }
        }
        await Promise.all([next(), next()])
        if (signal.aborted) return
        if (list.length && !found.length)
          throw Error('Inventory is unavailable for that ZIP right now. Try again.')
        display()
        setArea({ ...a, partial: a.partial || list.length !== found.length })
        localStorage.setItem('stock.zip', zip)
        error('')
      } catch (e) {
        if (!signal.aborted) error(e instanceof Error ? e.message : 'Couldn’t load inventory.')
      } finally {
        first = false
        running = false
        if (!signal.aborted) loading(false)
      }
    }
    load()
    const timer = setInterval(load, 300000)
    function resume() {
      if (!document.hidden) load()
    }
    document.addEventListener('visibilitychange', resume)
    return () => {
      clearInterval(timer)
      ctl.abort()
      document.removeEventListener('visibilitychange', resume)
    }
  }, [zip, radius, limit, reload, pos])
  function searchArea(next: string) {
    locationAttempt.current++
    locate(undefined)
    message('')
    setZip(next)
    edit(next)
    set(undefined)
    setArea(undefined)
    filter('all')
    more(8)
    error('')
    bump((v) => v + 1)
  }
  if (storeId) {
    const back = () => go('stock')
    if (detail?.shop.id !== Number(storeId))
      return (
        <section className="stock">
          <button className="link" onClick={back}>
            ← Local stock
          </button>
          <p role="status">{detailError || 'Loading store history…'}</p>
        </section>
      )
    return (
      <ShopDetail
        key={storeId + '-' + product}
        result={detail}
        back={back}
        initial={product}
        favorites={favorites}
      />
    )
  }
  function near() {
    const attempt=++locationAttempt.current
    if (pos) {
      searchArea(zip)
      return
    }
    if (!navigator.geolocation) {
      message('Location unavailable. Showing the selected ZIP.')
      return
    }
    message('Finding nearby stores…')
    navigator.geolocation.getCurrentPosition(
      ({ coords: c }) => {
        if(attempt!==locationAttempt.current)return
        more(8);set(undefined);setArea(undefined);filter('all');error('')
        locate([c.latitude, c.longitude])
        message('')
      },
      () => {if(attempt===locationAttempt.current)message('Location unavailable. Showing the selected ZIP.')},
      { timeout: 9000 },
    )
  }
  const dist = (s: Store) =>
    69 *
    Math.hypot(
      s.lat - (pos?.[0] ?? area?.lat ?? 32.6469),
      Math.cos(((area?.lat ?? 32.65) * Math.PI) / 180) * (s.lon - (pos?.[1] ?? area?.lon ?? -97.3325)),
    )
  const stores = (data?.stores || [])
    .filter((s) => dist(s) <= Number(radius))
    .sort((a, b) => dist(a) - dist(b))
  const fresh = (i: Item) => status(i, now) === 'Likely restock'
  const rows = stores
    .map((s) => ({
      ...s,
      items: s.items
        .filter(
          (i) =>
            mode === 'all' ||
            (mode === 'rises'
              ? fresh(i)
              : ['Reported', 'Checking rise', 'Likely restock'].includes(status(i, now))),
        )
        .sort((a, b) => Number(fresh(b)) - Number(fresh(a))),
    }))
    .filter((s) => s.items.length)
  return (
    <section className="stock">
      <a href={link('discover')} className="link">
        ← Discover
      </a>
      <p className="eyebrow">Dollar General · Pokémon</p>
      <h1>Local stock</h1>
      <form
        className="zipForm"
        onSubmit={(e) => {
          e.preventDefault()
          searchArea(search)
        }}
      >
        <input
          aria-label="ZIP code"
          value={search}
          required
          inputMode="numeric"
          pattern="[0-9]{5}"
          placeholder="ZIP code"
          maxLength={5}
          onChange={(e) => edit(e.target.value.replace(/[^0-9]/g, ''))}
        />
        <button type="submit" className="primary">
          Search ZIP
        </button>
        <Segments
          items={[
            ['10', '10 mi'],
            ['25', '25 mi'],
          ]}
          value={radius}
          set={(v) => {
            if (v !== radius) {
              localStorage.setItem('stock.radius', v)
              change(v)
              more(8)
              set(undefined)
              setArea(undefined)
              filter('all')
            }
          }}
        />
        <button type="button" className="secondary" onClick={near}>
          <LocateFixed size={16} />
          {pos ? 'Reset to ' + zip : 'Near me'}
        </button>
      </form>
      <p role="status">
        {issue ||
          (pos
            ? 'Stores near your location.'
            : (area ? area.city + ', ' + area.state : zip === '76134' ? 'Fort Worth, TX' : '') + ' ' + zip)}
        {busy
          ? ' · Checking stores… ' + progress
          : data && (
              <>
                {' '}
                · {stores.length}
                {area && area.stores.length > stores.length ? ' of ' + area.stores.length : ''} stores{' '}
                {data.at > 0 && '· Latest reading ' + new Date(data.at).toLocaleString()}
              </>
            )}
      </p>
      {data?.backup && <small>Backup feed · Check reading times. Restock history may be delayed.</small>}
      {area?.partial && <small>Showing available locations. The directory may be incomplete.</small>}
      {favorites.controls}
      {data && stores.length > 0 && (
        <History
          key={zip + radius}
          data={{ ...data, stores, events: data.events?.filter((e) => stores.some((s) => s.id === e.store)) }}
        />
      )}
      {data && !stores.length && (
        <p>No stores found within {radius} miles. Try a nearby ZIP or expand the radius.</p>
      )}
      {area && area.stores.length > limit && (
        <button className="secondary" disabled={busy} onClick={() => more(limit + 6)}>
          Load more stores
        </button>
      )}
      <Segments
        items={[
          ['all', 'All products'],
          ['stock', 'Above usual'],
          ['rises', 'Restocks'],
        ]}
        value={mode}
        set={filter}
      />
      <details>
        <summary>How we spot restocks</summary>
        <p>
          We check the seven default stores every 30 minutes and other tracked stores about hourly. A rise needs two readings above the baseline. After at least
          48 hours we can discount recurring counts. A gap over four hours resets confirmation. “Reported”
          means DG lists stock, even if the shelf is empty. Check before driving. Counts can overlap across
          listings.
        </p>
      </details>
      {err && (
        <p role="status">
          {err} {data && 'Showing the last check.'}
        </p>
      )}
      {!data && !err && <p>Checking stores…</p>}
      {data && stores.length > 0 && !rows.length && (
        <p>
          {mode === 'rises'
            ? 'No confirmed increases in the last six hours.'
            : 'No listings above usual counts.'}
        </p>
      )}
      <div className="shops">
        {rows.map((s) => (
          <article key={s.id}>
            <p className="meta">
              #{s.id} · {s.zip} · {dist(s).toFixed(1)} mi {pos ? 'away' : 'from ' + zip}
            </p>
            <div className="favLine">
              <h3>
                <a className="storeLink" href={link('stock/' + s.id)}>
                  {s.address}
                  <small>
                    <ChartNoAxesCombined size={15} /> View inventory history →
                  </small>
                </a>
              </h3>
              {favorites.star(s)}
            </div>
            {s.items.map((i) => (
              <a
                href={link('stock/' + s.id + '/' + i.upc)}
                key={i.upc}
                className="reading"
                data-status={status(i, now)}
              >
                <span>
                  {i.name}
                  <small>{i.upc}</small>
                </span>
                <span>
                  {status(i, now) === 'Stale'
                    ? i.state
                      ? 'Last known · ' +
                        new Date(i.state.at).toLocaleString([], {
                          month: 'short',
                          day: 'numeric',
                          hour: 'numeric',
                          minute: '2-digit',
                        })
                      : 'Unavailable'
                    : status(i, now)}
                  {fresh(i) && ' +' + (i.state!.count - i.state!.rise!.from)}
                  {i.state?.floor ? <small>Usual {i.state.floor}</small> : null}
                </span>
                <strong>{i.state?.count ?? '—'}</strong>
              </a>
            ))}
          </article>
        ))}
      </div>
      <p className="meta">
        Locations from the <a href="https://www.fna.usda.gov/snap/retailer-locator">USDA retailer locator</a>.
        Availability comes from DG. Some locations may be missing. Favorites are tracked until removed. Other
        new stores are checked for seven days after viewing.
      </p>
      <p className="meta">
        ZIP coordinates from{' '}
        <a href="https://www.geonames.org/" rel="noreferrer">
          GeoNames
        </a>{' '}
        · <a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a> · Distances are straight-line
        estimates.
      </p>
    </section>
  )
}
