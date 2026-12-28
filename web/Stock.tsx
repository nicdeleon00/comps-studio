import { useEffect, useState } from 'react'
import { LocateFixed, ArrowUpRight } from 'lucide-react'
import { Segments } from './ui.tsx'
type Item = {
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
type Data = { at: number; stores: Store[] }
const hour = 3600000
function status({ state: s }: Item, now: number) {
  if (!s || now - s.at > 3 * hour) return 'Stale'
  if (!s.count) return 'Out'
  if (s.rise && now - s.rise.at <= 6 * hour) return 'Likely restock'
  if (s.count <= s.floor) return 'Usual count'
  if (s.pending) return 'Checking rise'
  return 'Reported'
}
export function Stock() {
  const [data, set] = useState<Data>(),
    [err, error] = useState(false),
    [mode, filter] = useState('all')
  const [pos, locate] = useState<number[]>(),
    [issue, message] = useState('')
  const [now, tick] = useState(Date.now)
  useEffect(() => {
    const ctl = new AbortController()
    async function load() {
      tick(Date.now())
      try {
        const r = await fetch(
          location.protocol === 'file:' ||
            location.hostname === '127.0.0.1' ||
            location.hostname === 'localhost'
            ? 'https://comps-studio.keenwave262144.chatgpt.site/feed/stock.json'
            : '/feed/stock.json',
          { cache: 'no-store', signal: ctl.signal },
        )
        if (!r.ok) throw Error()
        const d = await r.json()
        if (!d.at || !d.stores.length) throw Error()
        set(d)
        error(false)
      } catch {
        if (!ctl.signal.aborted) error(true)
      }
    }
    load()
    const timer = setInterval(load, 300000)
    return () => {
      clearInterval(timer)
      ctl.abort()
    }
  }, [])
  function near() {
    if (pos) {
      locate(undefined)
      message('')
      return
    }
    if (!navigator.geolocation) {
      message('Location unavailable. Showing 76134.')
      return
    }
    message('Finding nearby stores…')
    navigator.geolocation.getCurrentPosition(
      ({ coords: c }) => {
        locate([c.latitude, c.longitude])
        message('')
      },
      () => message('Location unavailable. Showing 76134.'),
      { timeout: 9000 },
    )
  }
  const dist = (s: Store) =>
    69 * Math.hypot(s.lat - (pos?.[0] ?? 32.65), 0.842 * (s.lon - (pos?.[1] ?? -97.34)))
  const stores = (data?.stores || []).slice().sort((a, b) => dist(a) - dist(b))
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
      <p className="eyebrow">Dollar General / Fort Worth</p>
      <h1>Local stock</h1>
      <button className="secondary" onClick={near}>
        <LocateFixed size={16} />
        {pos ? 'Reset to 76134' : 'Near me'}
      </button>
      <p>
        {issue || (pos ? 'Sorted by distance on this device.' : 'Starting from ZIP 76134.')}{' '}
        {data && (
          <>
            {' '}
            {stores.length} stores · Last check {new Date(data.at).toLocaleString()}
          </>
        )}
      </p>
      {pos && stores.length > 0 && dist(stores[0]) > 15 && (
        <p>Coverage is currently limited to south Fort Worth.</p>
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
          Couldn’t refresh inventory. {data ? 'Showing the last check.' : 'Try again shortly.'}
        </p>
      )}
      {!data && !err && <p>Checking stores…</p>}
      {data && !rows.length && (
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
              #{s.id} · {s.zip} · {dist(s).toFixed(1)} mi {pos ? 'away' : 'from 76134'}
            </p>
            <h3>
              <a
                target="_blank"
                rel="noreferrer"
                href={'https://www.dollargeneral.com/store-directory/tx/fort-worth/' + s.id}
              >
                {s.address} <ArrowUpRight size={17} />
              </a>
            </h3>
            {s.items.map((i) => (
              <div key={i.upc} className="reading" data-status={status(i, now)}>
                <span>
                  {i.name}
                  <small>{i.upc}</small>
                </span>
                <span>
                  {status(i, now)}
                  {fresh(i) && ' +' + (i.state!.count - i.state!.rise!.from)}
                  {i.state?.floor ? <small>Usual {i.state.floor}</small> : null}
                </span>
                <strong>{status(i, now) === 'Stale' ? '—' : i.state?.count}</strong>
              </div>
            ))}
          </article>
        ))}
      </div>
    </section>
  )
}
