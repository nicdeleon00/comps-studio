import { Stock } from './Stock.tsx'
import { createRoot } from 'react-dom/client'
import { useCloud } from './cloud.ts'
import { Accounts } from './Accounts.tsx'
import { createPortal } from 'react-dom'
import { useEffect, useMemo, useRef, useState, useDeferredValue } from 'react'
import {
  Compass,
  FlaskConical,
  Store,
  LibraryBig,
  Search,
  Star,
  ArrowLeftRight,
  Bell,
  CircleUserRound,
  Settings,
  RefreshCw,
  Download,
  Upload,
  Layers,
  Plus,
  Trash2,
  ArrowRight,
  Copy,
} from 'lucide-react'
import '@fontsource-variable/geist/index.css'
import '@fontsource-variable/source-serif-4/index.css'
import '@fontsource/barlow-condensed/latin-800.css'
import '@fontsource/ibm-plex-mono/latin-500.css'
import './style.css'
import './print.css'
import './night.css'
import { Lab } from './Lab.tsx'
import { emptyBook, findProducts, money, parseBook, quote, inputMoney, normalize } from './model.ts'
import type { Product, Category, Lot, Book } from './model.ts'
import { load } from './feed.ts'
import type { Market } from './feed.ts'
import { Context, Dialog, Row, useApp, Segments } from './ui.tsx'
import type { Panel } from './ui.tsx'
import { Discover, Sets, Movers, Deals } from './Discover.tsx'
import { Detail } from './Detail.tsx'
import { Collection, Watchlist, LotForm, download } from './Collection.tsx'
import { readCollection, signature } from './import.ts'

import { pages } from './host.ts'
const storage = pages ? 'comps.studio.pages.1' : 'comps.studio.1'
const tabs = [
  ['discover', 'Discover', Compass],
  ['collection', 'Collection', LibraryBig],
  ['sets', 'Sets', Layers],
  ['watchlist', 'Watchlist', Star],
  ['trade', 'Trade', ArrowLeftRight],
  ['stock', 'Stock', Store],
  ['lab', 'Lab', FlaskConical],
] as const
const readRoute = () => location.hash.slice(1) || 'discover'
type SearchMemory = { query: string; type: Category | 'all'; limit: number; scroll: number }
function SearchPanel({ choose, memory }: { choose: (p: Product) => void; memory?: SearchMemory }) {
  const { all, board, products, book } = useApp()
  const [query, set] = useState(memory?.query ?? ''),
    q = useDeferredValue(query)
  const [type, filter] = useState<Category | 'all'>(memory?.type ?? 'all'),
    [limit, more] = useState(memory?.limit ?? 36)
  const field = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (!memory) return
    const frame = requestAnimationFrame(() => {
      field.current?.focus({ preventScroll: true })
      const dialog = field.current?.closest('dialog')
      if (dialog) dialog.scrollTop = memory.scroll
    })
    return () => cancelAnimationFrame(frame)
  }, [memory])
  function pick(p: Product) {
    if (memory)
      Object.assign(memory, { query, type, limit, scroll: field.current?.closest('dialog')?.scrollTop ?? 0 })
    choose(p)
  }
  const hits = useMemo(
    () =>
      normalize(q)
        ? findProducts(all, q, type, limit)
        : board[type === 'all' ? 'en' : type].map((id) => products.get(id)!),
    [all, q, type, limit],
  )
  return (
    <>
      <div className="field searchField">
        <Search size={20} />
        <input
          autoFocus
          ref={field}
          value={query}
          placeholder="Search by card, set or number"
          onKeyDown={(e) => {
            if (e.key === 'Enter' && q === query && hits[0]) pick(hits[0])
          }}
          onChange={(e) => {
            set(e.target.value)
            more(36)
          }}
        />
      </div>
      <Segments<Category | 'all'>
        value={type}
        set={filter}
        items={[
          ['all', 'All'],
          ['en', 'English'],
          ['ja', 'Japanese'],
          ['sealed', 'Sealed'],
        ]}
      />
      <p>
        {!q
          ? 'Collector picks'
          : hits.length
            ? 'Matches'
            : 'No matches. Try the card name or collector number.'}
      </p>
      {hits.map((p) => {
        const count = book.lots.filter((l) => l.product === p.id).reduce((a, b) => a + b.count, 0)
        return (
          <Row p={p} key={p.id} onClick={() => pick(p)}>
            <div className="numeric">
              <b>{money(quote(p))}</b>
              {count > 0 && <small>{count} owned</small>}
            </div>
          </Row>
        )
      })}
      {hits.length === limit && (
        <button className="link" onClick={() => more(limit + 36)}>
          Load more
        </button>
      )}
    </>
  )
}
function Importer() {
  const { products, book, save, panel } = useApp()
  const [batch, set] = useState<ReturnType<typeof readCollection>>(),
    [error, report] = useState(''),
    [skip, toggle] = useState(true)
  const owned = new Set(book.lots.map(signature))
  const fresh = batch?.accepted.filter((l) => !skip || !owned.has(signature(l))) || []
  return (
    <div className="block">
      <h3>Move a collection</h3>
      <p>
        Preview a Comps CSV. Imports keep costs, copies, printings and grades. Market quotes come from this
        catalog. Notes and raw card overrides stay in the source file.
      </p>
      <label className="secondary file">
        <Upload size={16} />
        Choose collection CSV
        <input
          type="file"
          accept=".csv"
          onChange={async (e) => {
            const f = e.target.files?.[0]
            e.target.value = ''
            if (!f) return
            report('')
            set(undefined)
            try {
              set(readCollection(await f.text(), products))
            } catch (err) {
              report((err as Error).message)
            }
          }}
        />
      </label>
      {error && <p role="alert">{error}</p>}
      {batch && (
        <div>
          <p>
            {batch.accepted.length} matched · {batch.rejected.length} need review
          </p>
          <label className="actions">
            <input
              type="checkbox"
              style={{ width: 'auto', margin: 0 }}
              checked={skip}
              onChange={(e) => toggle(e.target.checked)}
            />
            Skip printings and conditions I already own
          </label>
          {fresh.slice(0, 4).map((l) => (
            <Row
              key={l.id}
              p={products.get(l.product)!}
              sub={l.count + ' × ' + (l.grade || l.condition) + ' · ' + l.binder}
            />
          ))}
          {!!batch.rejected.length && (
            <details>
              <summary>Skipped rows</summary>
              {batch.rejected.map((s) => (
                <p key={s}>{s}</p>
              ))}
            </details>
          )}
          <button
            disabled={!fresh.length}
            className="primary block"
            onClick={() => {
              save({ ...book, lots: [...fresh, ...book.lots] }, 'Collection imported')
              panel(null)
            }}
          >
            Import {fresh.reduce((a, l) => a + l.count, 0)} copies
          </button>
        </div>
      )}
    </div>
  )
}
const ipaURL =
  'https://github.com/nicdeleon00/comps-studio/releases/download/ios-test-52674871956/Comps-Studio.ipa'
function IPhoneDownload({ full = false }: { full?: boolean }) {
  return (
    <a
      className="ipaDownload"
      href={ipaURL}
      download="Comps-Studio.ipa"
      title="Download iPhone test IPA · Signing required"
      aria-label="Download iPhone test IPA"
    >
      <Download size={15} aria-hidden="true" />
      {full ? 'Download iPhone IPA' : 'IPA'}
    </a>
  )
}
function Preferences() {
  const { book, save, all, date, refresh, status, notice, info } = useApp()
  return (
    <>
      <h2>Settings</h2>
      <h3>Appearance</h3>
      <Segments
        items={[
          ['system', 'System'],
          ['light', 'Light'],
          ['dark', 'Dark'],
        ]}
        value={book.theme || 'system'}
        set={(theme) => save({ ...book, theme })}
      />
      <div className="ipaNote">
        <IPhoneDownload full />
        <small>12.1 MB · Re-sign this test build before installation.</small>
      </div>
      <h3 className="block">Market data</h3>
      <p>
        {all.length.toLocaleString()} products · {new Date(date).toLocaleDateString()} · {status}
      </p>
      {info && (
        <p>
          Published {new Date(date).toLocaleString()} · Provider update{' '}
          {new Date(info.providerAt).toLocaleString()} · {info.successful} of {info.sets} sets checked.{' '}
          {info.carriedSets.length > 0
            ? info.carriedSets.length + ' sets lack current quotes. Older prices are retained.'
            : ''}
        </p>
      )}
      <p>
        USD market estimates from{' '}
        <a href="https://openapi.tcgtracking.com/" target="_blank" rel="noreferrer">
          Open TCG API
        </a>
        . Changes in the card shelf use the period available since the price source changed, up to 30 days.
      </p>
      <button className="secondary" disabled={status === 'Updating'} onClick={refresh}>
        <RefreshCw size={16} />
        Refresh catalog
      </button>
      <h3 className="block">Your library</h3>
      <p>Back up your collection, watchlist and sales before replacing a library.</p>
      <div className="actions">
        <button className="secondary" onClick={() => download('comps.json', JSON.stringify(book))}>
          <Download size={16} />
          Back up
        </button>
        <label className="secondary file">
          <Upload size={16} />
          Restore
          <input
            type="file"
            accept=".json"
            onChange={async (e) => {
              const f = e.target.files?.[0]
              e.target.value = ''
              if (!f) return
              try {
                const b = parseBook(await f.text())
                const ids = new Set(all.map((p) => p.id))
                if ([...b.lots, ...b.sales.map((s) => s.lot)].some((l) => !ids.has(l.product))) throw Error()
                if (
                  confirm(
                    'Replace the current library with ' +
                      b.lots.length +
                      ' entries and ' +
                      b.sales.length +
                      ' sales?',
                  )
                )
                  save(b, 'Library restored')
              } catch {
                notice('Invalid backup or missing products')
              }
            }}
          />
        </label>
      </div>
      <Importer />
    </>
  )
}
type Offer = { products: number[]; cash: string }
const blank = (): Offer => ({ products: [], cash: '' })
function Trade({ offers, set }: { offers: Offer[]; set: (v: Offer[]) => void }) {
  const { panel, products, notice } = useApp()
  const amount = (offer: Offer) =>
    offer.products.reduce((sum, id) => sum + (quote(products.get(id)) || 0), inputMoney(offer.cash) || 0)
  const gap = amount(offers[0]) - amount(offers[1])
  const update = (i: number, o: Offer) => set(offers.map((v, j) => (i === j ? o : v)))
  async function copy() {
    const text = offers
      .map(
        (o, i) =>
          (i === 0 ? 'Giving' : 'Receiving') +
          ' · ' +
          money(amount(o)) +
          '\n' +
          o.products
            .map((id) => {
              const p = products.get(id)!
              return p.name + ' ' + p.number + ' · ' + p.set + ' · ' + money(quote(p))
            })
            .join('\n') +
          '\nCash ' +
          money(inputMoney(o.cash) || 0),
      )
      .join('\n\n')
    try {
      await navigator.clipboard.writeText(text)
      notice('Trade summary copied')
    } catch {
      notice('Clipboard unavailable')
    }
  }
  const incomplete = offers.some(
    (o) => (o.cash && inputMoney(o.cash) == null) || o.products.some((id) => quote(products.get(id)) == null),
  )
  return (
    <>
      <h1>Trade desk</h1>
      <button className="secondary" onClick={() => panel('account')}>
        Friends & offers
      </button>
      <p>Compare both sides at current market prices. Your collection stays unchanged.</p>
      <div className="trade">
        {offers.map((o, i) => (
          <section className="surface" key={i}>
            <div className="sectionHead">
              <h2>{i === 0 ? 'You give' : 'You get'}</h2>
              <b>{money(amount(o))}</b>
            </div>
            {o.products.map((id, j) => (
              <div className="actions" key={j}>
                <Row p={products.get(id)!} />
                <button
                  className="icon"
                  title="Remove"
                  onClick={() => update(i, { ...o, products: o.products.filter((_, k) => k !== j) })}
                >
                  <Trash2 size={16} />
                </button>
              </div>
            ))}
            <button className="secondary block" onClick={() => panel(i === 0 ? 'tradeGive' : 'tradeGet')}>
              <Plus size={16} /> Add product
            </button>
            <label>
              Cash ($)
              <input
                inputMode="decimal"
                placeholder="0.00"
                value={o.cash}
                onChange={(e) => update(i, { ...o, cash: e.target.value })}
              />
            </label>
          </section>
        ))}
      </div>
      <h2 className="block">
        {incomplete
          ? 'Missing price or invalid cash'
          : !gap
            ? 'Even trade'
            : money(Math.abs(gap)) + (gap > 0 ? ' in their favor' : ' in your favor')}
      </h2>
      <div className="actions block">
        <button className="primary" disabled={!!incomplete} onClick={copy}>
          <Copy size={16} />
          Copy proposal
        </button>
        <button className="secondary" onClick={() => set([blank(), blank()])}>
          Clear
        </button>
      </div>
    </>
  )
}

function App() {
  const [market, set] = useState<Market>(),
    [status, report] = useState('Loading')
  const [route, routeTo] = useState(readRoute),
    [overlay, panel] = useState<Panel>(() =>
      new URLSearchParams(location.search).get('join') === '1' ? 'account' : null,
    ),
    [lot, edit] = useState<Lot | null>(null)
  const [toast, notice] = useState(''),
    [offers, setOffers] = useState([blank(), blank()])
  const damaged = useRef(false)
  const cloud = useCloud()
  useEffect(() => {
    if (overlay === 'account' && !cloud.value) return
    const url = new URL(location.href)
    if (!url.searchParams.has('join')) return
    url.searchParams.delete('join')
    history.replaceState(history.state, '', url)
  }, [overlay, cloud.value])
  const [local, update] = useState<Book>(() => {
    try {
      const text = localStorage.getItem(storage)
      return text ? parseBook(text) : emptyBook()
    } catch {
      damaged.current = true
      return emptyBook()
    }
  })
  const book = cloud.value?.snap.book ?? local
  useEffect(() => {
    const media = matchMedia('(prefers-color-scheme: dark)')
    const apply = () => {
      document.documentElement.dataset.theme =
        !book.theme || book.theme === 'system' ? (media.matches ? 'dark' : 'light') : book.theme
    }
    apply()
    media.addEventListener('change', apply)
    return () => media.removeEventListener('change', apply)
  }, [book.theme])
  const parent = useRef('discover')
  const searchMemory = useRef<SearchMemory>({ query: '', type: 'all', limit: 36, scroll: 0 })
  const returnToSearch = useRef(false)
  const scroll = useRef(0)
  useEffect(() => {
    function changed(event: StorageEvent) {
      if (event.key !== storage) return
      try {
        update(event.newValue ? parseBook(event.newValue) : emptyBook())
      } catch {
        damaged.current = true
        notice('Local library changed. Restore a backup before editing.')
      }
    }
    window.addEventListener('storage', changed)
    return () => window.removeEventListener('storage', changed)
  }, [])
  async function refresh() {
    report('Updating')
    try {
      const live = await load(true)
      set(live)
      report(live.offline ? 'Offline snapshot' : 'Online')
    } catch {
      report('Offline snapshot')
    }
  }
  useEffect(() => {
    load(false, set)
      .then((data) => {
        set(data)
        report(data.offline ? 'Offline snapshot' : data.info ? 'Online' : 'Bundled snapshot')
        if (!data.info && Date.now() - data.date > 86400000 && navigator.onLine) void refresh()
      })
      .catch(() => void refresh())
    const move = () => {
      const back = returnToSearch.current && readRoute() === parent.current
      if (!readRoute().startsWith('product/')) returnToSearch.current = false
      panel(back ? 'search' : null)
      edit(null)
      routeTo(readRoute())
      if (!readRoute().startsWith('product/'))
        window.scrollTo(0, readRoute() === parent.current ? scroll.current : 0)
    }
    window.addEventListener('hashchange', move)
    const timer = window.setInterval(() => {
      if (!document.hidden && navigator.onLine) void refresh()
    }, 3600000)
    window.addEventListener('online', refresh)
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'k' && !document.querySelector('dialog[open]')) {
        e.preventDefault()
        panel('search')
      }
    }
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('hashchange', move)
      window.clearInterval(timer)
      window.removeEventListener('online', refresh)
      window.removeEventListener('keydown', onKey)
    }
  }, [])
  useEffect(() => {
    if (!toast) return
    const t = setTimeout(() => notice(''), 2700)
    return () => clearTimeout(t)
  }, [toast])
  function save(b: Book, msg = '') {
    if (cloud.value) {
      try {
        cloud.queue(b)
        notice(msg || 'Pending sync')
      } catch {
        alert('Could not save. Check account sync and try again.')
      }
      return
    }
    if (damaged.current && msg !== 'Library restored') {
      alert('Your library could not be read. Restore a valid backup before editing.')
      return
    }
    try {
      localStorage.setItem(storage, JSON.stringify(b))
      damaged.current = false
      update(b)
      notice(msg)
    } catch {
      alert('Browser storage is unavailable. Your changes were not saved.')
    }
  }
  function go(path: string) {
    panel(null)
    edit(null)
    location.hash = path
    routeTo(path)
  }
  function open(p: Product, v?: string) {
    if (!route.startsWith('product/')) {
      parent.current = route
      scroll.current = window.scrollY
    }
    go('product/' + p.id + '/' + encodeURIComponent(v || p.variants[0][0]))
  }
  function select(p: Product) {
    if (overlay === 'search') {
      returnToSearch.current = true
      return open(p)
    }
    setOffers(
      offers.map((o, i) =>
        i === (overlay === 'tradeGive' ? 0 : 1) ? { ...o, products: [...o.products, p.id] } : o,
      ),
    )
    panel(null)
  }
  if (!market)
    return (
      <div className="boot">
        <img src="./mark.svg" width="60" alt="Comps" />
        {status === 'Offline snapshot' ? (
          <button className="primary" onClick={refresh}>
            Retry connection
          </button>
        ) : (
          <span>Loading catalog…</span>
        )}
      </div>
    )
  const [kind, id, variant] = route.split('/'),
    p = kind === 'product' ? market.products.get(+id) : null
  const selected = p?.variants.find((v) => encodeURIComponent(v[0]) === variant)?.[0]
  const [page, sub] = (p ? parent.current : route).split('/')
  const alerts = Object.entries(book.watch).filter(
    ([k, v]) => v > 0 && (quote(market.products.get(+k)) ?? Infinity) <= v,
  ).length
  return (
    <Context.Provider value={{ ...market, book, save, open, edit, panel, go, status, refresh, notice }}>
      <header>
        <div className="shell nav">
          <a className="brand" href="#discover">
            <svg viewBox="0 0 46 40" width="44" height="40" aria-hidden="true">
              <path fill="currentColor" d="M1 33 14 5h7L8 33zm10 0L24 5h7L18 33zm10 0L34 5h7L28 33z" />
            </svg>
            <i>Comps</i>
          </a>
          <nav>
            {tabs.map(([key, label, Icon]) => (
              <a key={key} href={'#' + key} className={page === key ? 'active' : ''}>
                <Icon size={17} />
                {label}
              </a>
            ))}
          </nav>
          <button className="searchBtn" title="Search catalog" onClick={() => panel('search')}>
            <Search size={18} />
            <span>Search cards, sets…</span>
            <kbd>{/Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl'} K</kbd>
          </button>
          <IPhoneDownload />
          <button title="Price alerts" className="plain" onClick={() => panel('alerts')}>
            <Bell size={20} />
            {alerts > 0 && <i />}
          </button>
          <button title="Settings" className="plain" onClick={() => panel('settings')}>
            <Settings size={20} />
          </button>
          <button
            className="accountAccess"
            aria-label={cloud.value ? 'My account' : 'Sign in or register'}
            title={cloud.value ? 'My account' : 'Sign in or register'}
            onClick={() => panel('account')}
          >
            <CircleUserRound size={20} />
            <span>{cloud.value ? 'Account' : 'Sign in'}</span>
          </button>
        </div>
      </header>
      <main className="shell">
        {cloud.value && (cloud.value.conflict || cloud.value.pending || cloud.error) && (
          <button className="link" onClick={() => panel('account')}>
            {cloud.value.conflict
              ? 'Resolve library conflict'
              : cloud.error || 'Changes pending · Keep this tab open'}
          </button>
        )}
        {(market.offline || Date.now() - market.date > 36 * 3600000) && (
          <p role="status">
            Showing saved prices from {new Date(market.date).toLocaleDateString()}.{' '}
            <button className="link" onClick={refresh}>
              Check for updates
            </button>
          </p>
        )}
        {!cloud.value && damaged.current && (
          <p role="alert">
            Your local library could not be read. Editing is paused. Check browser storage or restore a backup
            in Settings.
          </p>
        )}
        {page === 'lab' ? (
          <Lab path={p ? parent.current : route} />
        ) : page === 'stock' ? (
          <Stock
            key={cloud.value?.session.user.id || 'guest'}
            token={cloud.value?.session.access_token}
            storeId={sub}
            product={route.split('/')[2]}
          />
        ) : page === 'collection' ? (
          <Collection />
        ) : page === 'sets' ? (
          <Sets id={sub} key={sub} />
        ) : page === 'watchlist' ? (
          <Watchlist />
        ) : page === 'trade' ? (
          <Trade offers={offers} set={setOffers} />
        ) : (
          <Discover />
        )}
      </main>
      <footer className="shell">
        <span>Comps · USD estimates · {new Date(market.date).toLocaleDateString()}</span>
        <button className="link" onClick={() => panel('settings')}>
          Data & backups <ArrowRight size={15} />
        </button>
      </footer>
      {p && (
        <Dialog wide name={p.name} close={() => go(parent.current)}>
          <Detail key={p.id} p={p} initial={selected} />
        </Dialog>
      )}
      {overlay && (
        <Dialog name={overlay} close={() => panel(null)}>
          {overlay === 'account' ? (
            <Accounts cloud={cloud} local={local} />
          ) : overlay === 'settings' ? (
            <>
              <button className="secondary" onClick={() => panel('account')}>
                {cloud.value ? 'Friends & account' : 'Collector sign-in'}
              </button>
              <Preferences />
            </>
          ) : overlay === 'alerts' ? (
            <Watchlist alerts />
          ) : overlay === 'movers' ? (
            <Movers full />
          ) : overlay === 'deals' ? (
            <Deals full />
          ) : (
            <SearchPanel choose={select} memory={overlay === 'search' ? searchMemory.current : undefined} />
          )}
        </Dialog>
      )}
      {lot && (
        <Dialog name="Holding" close={() => edit(null)}>
          <LotForm initial={lot} close={() => edit(null)} />
        </Dialog>
      )}
      {toast && <Toast text={toast} />}
    </Context.Provider>
  )
}
function Toast({ text }: { text: string }) {
  const [target, attach] = useState<Element>(document.body)
  useEffect(() => {
    attach(Array.from(document.querySelectorAll('dialog[open]')).at(-1) || document.body)
  })
  return createPortal(
    <div className="toast" role="status">
      {text}
    </div>,
    target,
  )
}
createRoot(document.getElementById('root')!).render(<App />)
