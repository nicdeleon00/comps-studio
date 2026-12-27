import { catalog } from './model.ts'
import type { IndexFile, BoxFile, Deal, Point, Product, Board } from './model.ts'
const remote = 'https://nicdeleon00.github.io/comps/data/'
const api = 'https://openapi.tcgtracking.com/v1/'
declare global {
  interface Window {
    compsBundle?: Record<string, string>
  }
}
export function asset(path: string) {
  return window.compsBundle?.[path] || path
}
export async function json(url: string) {
  const data = document.getElementById(url)
  if (data) return JSON.parse(data.textContent!)
  const r = await fetch(url, { signal: AbortSignal.timeout(15000) })
  if (!r.ok) throw Error('Feed unavailable')
  return r.json()
}
export async function load(live: boolean) {
  const url = live ? remote : './feed/'
  const [en, ja, boxes, deals, board]: [IndexFile, IndexFile, BoxFile, { items: Deal[] }, Board] =
    await Promise.all([
      json(url + 'index.json'),
      json(url + 'index-ja.json'),
      json(url + 'sealed.json'),
      json(url + 'deals.json'),
      json('./feed/board.json'),
    ])
  if (!en.cards.length || !ja.cards.length || !boxes.items.length || !deals.items.length)
    throw Error('Incomplete catalog')
  const products = catalog(en, ja, boxes)
  if (
    [...board.spotlight, ...board.movers, ...board.en, ...board.ja, ...board.sealed, ...board.sets].some(
      (id) => !products.has(id),
    )
  )
    throw Error('Missing featured product')
  if (live) {
    const date = new Date(en.updatedAt).toISOString().slice(0, 10)
    const queue = [...board.spotlight, ...board.movers]
    await Promise.all(
      Array.from({ length: 3 }, async () => {
        while (queue.length) {
          const p = products.get(queue.shift()!)!,
            run = p.variants[0][0]
          if (board.history[p.id]?.[run]?.at(-1)?.[0] === date) continue
          try {
            const series = await historyFor(p, run)
            if (series.length) board.history[p.id] = { [run]: series }
          } catch {
            /* The on-disk history remains available with its original dates. */
          }
        }
      }),
    )
  }
  const all = Array.from(products.values())
  const sets = new Map<string, Product[]>()
  all.forEach((p) => {
    if (!sets.has(p.setID)) sets.set(p.setID, [])
    sets.get(p.setID)!.push(p)
  })
  return { board, products, all, sets, deals: deals.items, date: en.updatedAt, switchDay: en.priceSwitchDay }
}
export type Market = Awaited<ReturnType<typeof load>>
const shards = new Map<string, Promise<any>>()
function cached(url: string) {
  if (!shards.has(url)) {
    if (shards.size > 18) shards.delete(shards.keys().next().value!)
    shards.set(
      url,
      json(url).catch((e) => {
        shards.delete(url)
        throw e
      }),
    )
  }
  return shards.get(url)!
}
export async function historyFor(p: Product, key: string): Promise<Point[]> {
  if (p.type === 'ja') return []
  const sealed = p.type === 'sealed'
  const data = await cached(remote + (sealed ? 'sealed/' : 'cards/') + (p.id % 128) + '.json')
  return (sealed ? data.items[p.id] : data.cards['tcg:' + p.id]?.history?.[key]) || []
}
export async function offersFor(p: Product): Promise<{ finish: string; market: number; low: number }[]> {
  const data = await cached(api + (p.type === 'ja' ? 85 : 3) + '/sets/' + p.setID + '/pricing')
  const offers: Record<string, { market: number; low: number }> = data.prices[p.id]?.tcg || {}
  return Object.entries(offers).map(([finish, price]) => ({ finish, ...price }))
}
