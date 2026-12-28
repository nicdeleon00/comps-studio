import { useEffect, useState } from 'react'
import { LocateFixed, ArrowUpRight } from 'lucide-react'
import { Segments } from './ui.tsx'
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
type Data = { at: number; stores: Store[]; events?: EventRow[]; startedAt?: number }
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
            key={day}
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
type ShopResult = { shop: Store; events: EventRow[] }
const origin = ['localhost', '127.0.0.1', ''].includes(location.hostname)
  ? 'https://comps-studio.keenwave262144.chatgpt.site'
  : ''
async function request<T>(path: string, signal: AbortSignal): Promise<T> {
  const r = await fetch(origin + path, { signal, cache: 'no-store' })
  if (!r.ok)
    throw Error(
      r.status === 400
        ? 'Enter a valid five-digit US ZIP code.'
        : 'Couldn’t reach the store directory. Try again.',
    )
  return await r.json()
}
function ShopDetail({ result, back }: { result: ShopResult; back: () => void }) {
  const { shop, events } = result
  const [upc, pick] = useState(shop.items[0].upc)
  const [days, range] = useState('7')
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
      <p className="eyebrow">
        Dollar General · #{shop.id} · {shop.zip}
      </p>
      <h1>{shop.address}</h1>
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
        <label>
          Product
          <select
            aria-label="Product"
            value={upc}
            onChange={(e) => {
              pick(e.target.value)
              select(undefined)
            }}
          >
            {shop.items.map((i) => (
              <option key={i.upc} value={i.upc}>
                {i.name}
              </option>
            ))}
          </select>
        </label>
        <div className="graphHead">
          <span>
            <b>{point?.[1] ?? '—'}</b> reported
          </span>{' '}
          {point && short(point[0])}
        </div>
        <svg
          className="stockLine"
          viewBox="0 0 600 175"
          role="img"
          aria-label={active.name + ' reported units over time'}
          onPointerMove={(e) => {
            const rect = e.currentTarget.getBoundingClientRect()
            const px = ((e.clientX - rect.left) * 600) / rect.width
            if (points.length)
              select(points.reduce((a, b) => (Math.abs(x(b[0]) - px) < Math.abs(x(a[0]) - px) ? b : a))[0])
          }}
          onPointerLeave={() => select(undefined)}
        >
          {[0, 0.5, 1].map((v) => (
            <path d={'M12 ' + y(max * v) + 'H588'} key={v} stroke="var(--line)" />
          ))}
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

export function Stock() {
  const [search, edit] = useState(() => localStorage.getItem('stock.zip') || '76134')
  const [zip, setZip] = useState(search)
  const [radius, change] = useState(localStorage.getItem('stock.radius') === '25' ? '25' : '10')
  const [limit, more] = useState(8)
  const [area, setArea] = useState<Area>()
  const [data, set] = useState<Data>(),
    [err, error] = useState(''),
    [mode, filter] = useState('all')
  const [pos, locate] = useState<number[]>(),
    [issue, message] = useState('')
  const [now, tick] = useState(Date.now)
  const [busy, loading] = useState(false)
  const [progress, report] = useState('')
  const [reload, bump] = useState(0)
  const [detail, open] = useState<ShopResult>()
  const [scroll, remember] = useState(0)
  const [checking, check] = useState(0)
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
        if (zip === '76134' && radius === '10' && !reload) {
          const d = await request<Data>('/feed/stock.json', signal)
          if (!d.at || !d.stores.length) throw Error('Couldn’t load inventory.')
          set(d)
          setArea(undefined)
          error('')
          return
        }
        const a = await request<Area>('/stock/area?zip=' + zip + '&miles=' + radius, signal)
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
              const result = await request<ShopResult>('/stock/store?zip=' + zip + '&id=' + store.id, signal)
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
  }, [zip, radius, limit, reload])
  function searchArea(next: string) {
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
  async function show(s: Store) {
    check(s.id)
    try {
      const result = await request<ShopResult>(
        '/stock/store?id=' + s.id + '&zip=' + zip,
        AbortSignal.timeout(25000),
      )
      remember(window.scrollY)
      open(result)
      window.scrollTo(0, 0)
    } catch {
      error('Couldn’t load that store’s history. Try again.')
    } finally {
      check(0)
    }
  }
  if (detail)
    return (
      <ShopDetail
        result={detail}
        back={() => {
          open(undefined)
          requestAnimationFrame(() => window.scrollTo(0, scroll))
        }}
      />
    )
  function near() {
    if (pos) {
      locate(undefined)
      message('')
      return
    }
    if (!navigator.geolocation) {
      message('Location unavailable. Showing the selected ZIP.')
      return
    }
    message('Finding nearby stores…')
    navigator.geolocation.getCurrentPosition(
      ({ coords: c }) => {
        locate([c.latitude, c.longitude])
        message('')
      },
      () => message('Location unavailable. Showing the selected ZIP.'),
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
      <a href="#discover" className="link">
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
            ? 'Sorted by distance from you.'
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
      {area?.partial && <small>Showing available locations. The directory may be incomplete.</small>}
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
          We check each store and product hourly. A rise needs two readings above the baseline. After at least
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
            <h3>
              <button className="storeLink" disabled={!!checking} onClick={() => show(s)}>
                {s.address} <ArrowUpRight size={17} />
                <small>{checking === s.id ? 'Loading…' : 'Inventory history'}</small>
              </button>
            </h3>
            {s.items.map((i) => (
              <div key={i.upc} className="reading" data-status={status(i, now)}>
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
              </div>
            ))}
          </article>
        ))}
      </div>
      <p className="meta">
        Locations from the <a href="https://www.fna.usda.gov/snap/retailer-locator">USDA retailer locator</a>.
        Availability comes from DG. Some locations may be missing. New stores are checked for seven days after
        viewing.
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
