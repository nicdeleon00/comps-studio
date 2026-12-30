import {useEntry} from './routes.ts'
import {HoldingHistory} from './HoldingHistory.tsx'
import { useMemo, useState } from 'react'
import { Binder } from './Binder.tsx'
import type { FormEvent } from 'react'
import { Plus, Search, Download, ArrowRight, Star, Trash2, Copy, Undo2 } from 'lucide-react'
import type { Lot, Product, Condition, Book } from './model.ts'
import { conditions, quote, finish, totals, title, money, inputMoney, csv, sell, undo } from './model.ts'
import { useApp, Empty, Photo, Row, Watch, Segments } from './ui.tsx'

export const describe = (l: Lot) =>
  [
    l.condition === 'Graded' ? l.grade : l.condition,
    l.condition === 'Sealed' ? '' : finish(l.variant),
    l.binder,
  ]
    .filter(Boolean)
    .join(' · ')
const dollars = (v?: number) => (v == null ? '' : (v / 100).toFixed(2))
export function createLot(p: Product, v = p.variants[0][0]): Lot {
  return {
    id: crypto.randomUUID(),
    product: p.id,
    variant: v,
    condition: p.type === 'sealed' ? 'Sealed' : 'NM',
    binder: 'Main',
    count: 1,
    grade: '',
    added: Date.now(),
  }
}
export function download(name: string, body: string) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(
    new Blob([body], { type: name.endsWith('.csv') ? 'text/csv' : 'application/json' }),
  )
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 5000)
}
export function LotForm({ initial, close }: { initial: Lot; close: () => void }) {
  const { book, products, save } = useApp(),
    p = products.get(initial.product)!
  const [lot, set] = useState(initial),
    [count, quantity] = useState(String(initial.count)),
    [mode, tab] = useState('edit')
  const [baseline] = useState(() => JSON.stringify(book.lots.find((l) => l.id === initial.id)))
  const [paid, cost] = useState(dollars(lot.paid)),
    [value, estimate] = useState(dollars(lot.value)),
    [gross, price] = useState(''),
    [fees, charge] = useState('0')
  const existing = book.lots.some((x) => x.id === lot.id),
    selling = mode === 'sell',
    graded = lot.condition === 'Graded'
  const [error, report] = useState('')
  const net = (inputMoney(gross) ?? 0) - (inputMoney(fees) ?? 0)
  function submit(e: FormEvent) {
    e.preventDefault()
    if (JSON.stringify(book.lots.find((l) => l.id === initial.id)) !== baseline)
      return report('This holding changed elsewhere. Reopen it before saving.')
    if (selling) {
      const sale = inputMoney(gross),
        fee = inputMoney(fees)
      if (sale == null || fee == null) return report('Enter a total price and fees in dollars.')
      save(sell(book, initial.id, Number(count), sale, fee), 'Sale recorded')
    } else {
      if ((paid && inputMoney(paid) == null) || (graded && value && inputMoney(value) == null))
        return report('Use up to two decimal places.')
      const patch = {
        ...lot,
        count: Number(count),
        paid: inputMoney(paid),
        value: graded ? inputMoney(value) : undefined,
        binder: lot.binder.trim() || 'Main',
      }
      save(
        {
          ...book,
          lots: existing ? book.lots.map((x) => (x.id === patch.id ? patch : x)) : [patch, ...book.lots],
        },
        existing ? 'Changes saved' : 'Added to collection',
      )
    }
    close()
  }
  return (
    <form onSubmit={submit}>
      <h2>{existing ? 'Manage copy' : 'Add to collection'}</h2>
      <div className="row">
        <Photo p={p} />
        <div className="grow">
          <strong>{title(p)}</strong>
          <span className="meta">
            {p.set} · {p.number}
          </span>
        </div>
        <b>{money(quote(p, graded ? { ...lot, value: inputMoney(value) } : lot))}</b>
      </div>
      {existing && (
        <Segments
          value={mode}
          set={(v) => {
            tab(v)
            quantity(v === 'sell' ? '1' : String(initial.count))
            report('')
            set(initial)
          }}
          items={[
            ['edit', 'Edit'],
            ['sell', 'Record sale'],
          ]}
        />
      )}
      {selling ? (
        <>
          <label>
            Total sale price ($)
            <input required inputMode="decimal" value={gross} onChange={(e) => price(e.target.value)} />
          </label>
          <label>
            Fees and shipping ($)
            <input inputMode="decimal" value={fees} onChange={(e) => charge(e.target.value)} />
          </label>
          <button
            type="button"
            className="link"
            onClick={() => charge(dollars(Math.round(((inputMoney(gross) || 0) * 13) / 100)))}
          >
            Estimate 13% fees
          </button>
        </>
      ) : (
        <>
          {p.type !== 'sealed' && (
            <div className="pair">
              <label>
                Printing
                <select value={lot.variant} onChange={(e) => set({ ...lot, variant: e.target.value })}>
                  {p.variants.map(([v]) => (
                    <option key={v} value={v}>
                      {finish(v)}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Condition
                <select
                  value={lot.condition}
                  onChange={(e) => set({ ...lot, condition: e.target.value as Condition })}
                >
                  {conditions.map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </select>
              </label>
            </div>
          )}
          {graded && (
            <div className="pair">
              <label>
                Grade
                <input
                  placeholder="PSA 10"
                  required
                  maxLength={32}
                  value={lot.grade}
                  onChange={(e) => set({ ...lot, grade: e.target.value })}
                />
              </label>
              <label>
                Your value each ($)
                <input inputMode="decimal" value={value} onChange={(e) => estimate(e.target.value)} />
              </label>
            </div>
          )}
          <label>
            Binder
            <input
              list="binders"
              maxLength={60}
              value={lot.binder}
              onChange={(e) => set({ ...lot, binder: e.target.value })}
            />
          </label>
          <datalist id="binders">
            {Array.from(new Set(book.lots.map((l) => l.binder))).map((b) => (
              <option key={b}>{b}</option>
            ))}
          </datalist>
        </>
      )}
      <div className="pair">
        <label>
          Quantity
          <input
            required
            min="1"
            max={selling ? initial.count : 9999}
            type="number"
            value={count}
            onChange={(e) => quantity(e.target.value)}
          />
        </label>
        {!selling && (
          <label>
            Paid per copy ($)
            <input
              inputMode="decimal"
              placeholder="Optional"
              value={paid}
              onChange={(e) => cost(e.target.value)}
            />
          </label>
        )}
      </div>
      {selling && (
        <p>
          Net {money(net)} · Profit{' '}
          {initial.paid == null ? 'unknown' : money(net - initial.paid * Number(count))}
        </p>
      )}
      {error && <p role="alert">{error}</p>}
      <div className="actions block">
        <button className="primary grow">
          {selling ? 'Record sale' : existing ? 'Save changes' : 'Add to collection'}
        </button>
        {existing && !selling && (
          <button
            type="button"
            title="Remove copies"
            className="icon"
            onClick={() => {
              if (confirm('Remove all copies in this entry?')) {
                save({ ...book, lots: book.lots.filter((l) => l.id !== lot.id) }, 'Removed')
                close()
              }
            }}
          >
            <Trash2 size={18} />
          </button>
        )}
      </div>
    </form>
  )
}
export function Target({ p }: { p: Product }) {
  const { book, save } = useApp()
  const [target, set] = useState(dollars(book.watch[p.id] || undefined))
  return (
    <form
      className="actions target"
      onSubmit={(e) => {
        e.preventDefault()
        if (target && inputMoney(target) == null) return
        save(
          { ...book, watch: { ...book.watch, [p.id]: inputMoney(target) || 0 } },
          target ? 'Target saved' : 'Target cleared',
        )
      }}
    >
      <input
        pattern="[0-9]{1,7}([.][0-9]{1,2})?"
        inputMode="decimal"
        aria-label="Target price in dollars"
        placeholder="Target price ($)"
        value={target}
        onChange={(e) => set(e.target.value)}
      />
      <button className="secondary">Save target</button>
    </form>
  )
}
export function Watchlist({ alerts = false }: { alerts?: boolean }) {
  const { products, book, panel } = useApp()
  const watched = Object.keys(book.watch)
    .map((k) => products.get(+k)!)
    .filter(Boolean)
  const hit = (p: Product) => book.watch[p.id] > 0 && (quote(p) ?? Infinity) <= book.watch[p.id]
  const list = alerts ? watched.filter(hit) : watched
  return (
    <>
      <h1>{alerts ? 'Price alerts' : 'Watchlist'}</h1>
      <p>
        {alerts
          ? 'Targets reached at the latest market update.'
          : 'Star a product and set a target on its detail page.'}
      </p>
      {!list.length ? (
        <Empty
          heading={alerts ? 'No targets reached' : 'Save your next find'}
          body={
            alerts
              ? 'Check back after the next price update.'
              : 'Your starred cards and sealed products appear here.'
          }
        >
          {!alerts && (
            <button className="primary" onClick={() => panel('search')}>
              Find cards <Search size={17} />
            </button>
          )}
        </Empty>
      ) : (
        list.map((p) => (
          <div className="actions" key={p.id}>
            <Row p={p}>
              <div className="numeric">
                <b>{money(quote(p))}</b>
                <span className={hit(p) ? 'up' : 'meta'}>
                  {hit(p) ? 'Reached · ' : ''}
                  {book.watch[p.id] ? 'Target ' + money(book.watch[p.id]) : 'Set target'}
                </span>
              </div>
            </Row>
            <Watch p={p} />
          </div>
        ))
      )}
    </>
  )
}
export function spreadsheet(book: Book, products: Map<number, Product>, sales: boolean) {
  const fields = (l: Lot) => [
    l.product,
    products.get(l.product)?.name,
    products.get(l.product)?.set,
    l.variant,
    l.condition,
    l.grade,
    l.binder,
    l.count,
    dollars(l.paid),
    dollars(l.value),
    new Date(l.added).toISOString(),
  ]
  download(
    sales ? 'comps-sales.csv' : 'comps-collection.csv',
    csv([
      [
        'Product ID',
        'Name',
        'Set',
        'Printing',
        'Condition',
        'Grade',
        'Binder',
        'Count',
        'Paid each',
        'My value',
        'Date added',
        ...(sales ? ['Sold', 'Gross', 'Fees', 'Net'] : ['Market each']),
      ],
      ...(sales
        ? book.sales.map((s) => [
            ...fields(s.lot),
            new Date(s.date).toISOString(),
            dollars(s.gross),
            dollars(s.fees),
            dollars(s.gross - s.fees),
          ])
        : book.lots.map((l) => [...fields(l), dollars(quote(products.get(l.product), l))])),
    ]),
  )
}
const matching=(l:Lot)=>JSON.stringify([l.product,l.variant,l.grade.trim().toUpperCase(),l.condition])
export function Collection({portfolio}:{portfolio:React.ReactNode}) {
  const [view, setView] = useEntry('view','list')
  const { book, products, panel, edit, notice, save, open } = useApp()
  const [tab, select] = useEntry('tab','holdings'),
    [binder, choose] = useEntry('binder',''),
    [q, search] = useEntry('q',''),
    [sort, order] = useEntry('sort','added')
  const binders = [...new Set(book.lots.map((l) => l.binder))]
  const lots = useMemo(() => {
    const counts = new Map<string, number>()
    const key=matching
    for(const l of book.lots)if(!binder||binder===l.binder)counts.set(key(l),l.count+(counts.get(key(l))||0))
    const val = (l: Lot) => (quote(products.get(l.product), l) || 0) * l.count
    return book.lots
      .filter(
        (l) =>
          (!binder || l.binder === binder) &&
          (products.get(l.product)?.key || '').includes(q.toLowerCase()) &&
          (tab !== 'duplicates' || counts.get(key(l))! > 1),
      )
      .sort((a, b) => (sort === 'value' ? val(b) - val(a) : b.added - a.added))
  }, [book, binder, products, q, sort, tab])
  const { price, count, gain, unknown, basis } = totals(lots, products)
  const groups=new Map<string,Lot[]>()
  for(const lot of lots){
    const k=tab==='duplicates'?matching(lot):lot.id
    if(!groups.has(k))groups.set(k,[])
    groups.get(k)!.push(lot)
  }
  const sales = tab === 'sales'
  async function copy() {
    const text = lots
      .map(
        (l) =>
          l.count +
          ' × ' +
          products.get(l.product)?.name +
          ' · ' +
          products.get(l.product)?.number +
          ' · ' +
          (l.grade || l.condition) +
          ' · ' +
          money(quote(products.get(l.product), l)) +
          ' each',
      )
      .join('\n')
    try {
      await navigator.clipboard.writeText(text)
      notice('Sale list copied')
    } catch {
      notice('Clipboard unavailable')
    }
  }
  return (
    <>
      <div className="sectionHead">
        <h1>Collection</h1>
        <button className="primary" onClick={() => panel('search')}>
          <Plus size={17} />
          Add cards
        </button>
      </div>
      <Segments
        items={[
          ['holdings', 'Holdings'],
          ['duplicates', 'Duplicates'],
          ['sales', 'Sales'],
        ]}
        set={select}
        value={tab}
      />
      {!sales ? (
        <>
          {tab==='holdings'&&portfolio}
          <div className="metrics">
            <div>
              <small>Market value</small>
              <h2>{money(price)}</h2>
            </div>
            <div>
              <small>Gain on {basis} priced with cost</small>
              <h2 className={gain < 0 ? 'down' : gain > 0 ? 'up' : ''}>{basis ? money(gain) : '—'}</h2>
            </div>
            <div>
              <small>Copies</small>
              <h2>{count}</h2>
            </div>
          </div>
          {!!unknown && <p>{unknown} unpriced copies excluded from value.</p>}
          <div className="filters">
            <input placeholder="Filter cards" value={q} onChange={(e) => search(e.target.value)} />
            <select aria-label="Binder" value={binder} onChange={(e) => choose(e.target.value)}>
              <option value="">All binders</option>
              {binders.map((b) => (
                <option key={b}>{b}</option>
              ))}
            </select>
            <select aria-label="Sort" value={sort} onChange={(e) => order(e.target.value)}>
              <option value="added">Latest first</option>
              <option value="value">Highest value</option>
            </select>
          </div>
          {!lots.length ? (
            <Empty
              heading={book.lots.length ? 'No matching copies' : 'Start your first binder'}
              body="Add a card from search or bring in a Comps backup from Settings."
            >
              <button className="primary" onClick={() => panel('search')}>
                Search catalog <ArrowRight size={16} />
              </button>
            </Empty>
          ) : (
            <>
              {tab==='duplicates'&&<small>Two or more matching copies in this selection, with the same finish, condition and grade.</small>}
              <HoldingHistory lots={lots}/>
              <div className="inventoryTools">
                <p>
                  {view === 'list'
                    ? 'Inspect artwork and prices, or select Edit to record a sale.'
                    : 'Tap a card to inspect it or its price to edit.'}
                </p>
                <Segments
                  items={[
                    ['list', 'List'],
                    ['binder', 'Binder'],
                  ]}
                  value={view}
                  set={setView}
                />
              </div>
              {view === 'binder' ? (
                <Binder key={binder + q + sort + tab} name={binder || 'All binders'} lots={lots} />
              ) : (
                [...groups.values()].map(group => {
                  const l=group[0],copies=group.reduce((n,item)=>n+item.count,0)
                  const aggregate=totals(group,products)
                  const p = products.get(l.product)!
                  return (
                    <div className="ownedLine" key={l.id}><Row p={p} sub={copies + ' × ' + (group.length===1?describe(l):[l.grade||l.condition,finish(l.variant),group.length+' holdings'].join(' · '))} onClick={() => open(p,l.variant)}>
                      <div className="numeric">
                        <b>{money(aggregate.unknown?undefined:aggregate.price)}</b>
                        <span className="meta">{p.set}</span>
                      </div>
                    </Row>
                    <div className="ownedActions"><button className="secondary" onClick={()=>open(p,l.variant)}>Inspect</button><button className="link" onClick={()=>group.length>1?open(p,l.variant):edit(l)}>{group.length>1?"Manage":"Edit"}</button></div></div>
                  )
                })
              )}
              <button className="link block" onClick={copy}>
                <Copy size={16} />
                Copy sale list
              </button>
            </>
          )}
        </>
      ) : (
        <>
          <h2 className="block">
            Net proceeds · {money(book.sales.reduce((s, a) => s + a.gross - a.fees, 0))}
          </h2>
          {!book.sales.length && <p>Open a holding to record your first sale.</p>}
          {book.sales.map((s) => (
            <div className="actions" key={s.id}>
              <Row
                p={products.get(s.lot.product)!}
                sub={s.lot.count + ' sold · ' + new Date(s.date).toLocaleDateString()}
              >
                <div className="numeric">
                  <b>{money(s.gross - s.fees)}</b>
                  <span className="meta">
                    {s.lot.paid == null
                      ? 'Cost unknown'
                      : money(s.gross - s.fees - s.lot.count * s.lot.paid) + ' profit'}
                  </span>
                </div>
              </Row>
              <button
                className="icon"
                title="Undo sale"
                onClick={() => save(undo(book, s.id), 'Sale reversed')}
              >
                <Undo2 size={18} />
              </button>
            </div>
          ))}
        </>
      )}
      <div>
        <button className="link block" onClick={() => spreadsheet(book, products, sales)}>
          <Download size={16} />
          Export {sales ? 'sales' : 'collection'} CSV
        </button>
      </div>
    </>
  )
}
