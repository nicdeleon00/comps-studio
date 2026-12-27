import { catalog } from './model.ts'
import type { IndexFile, BoxFile, Deal, Point, Product, Board } from './model.ts'
const remote = 'https://comps-studio.keenwave262144.chatgpt.site/feed/'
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
  const online = live || location.hostname.endsWith('.chatgpt.site')
  const url = online ? remote : './feed/'
  const info = online ? await json(url + 'status.json') : null
  const version = info ? '?release=' + encodeURIComponent(info.release) : ''
  const [en, ja, boxes, deals, board]: [IndexFile, IndexFile, BoxFile, { items: Deal[] }, Board] =
    await Promise.all([
      json(url + 'index.json' + version),
      json(url + 'index-ja.json' + version),
      json(url + 'sealed.json' + version),
      json(url + 'deals.json' + version),
      json(url + 'board.json' + version),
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
  const all = Array.from(products.values())
  const sets = new Map<string, Product[]>()
  all.forEach((p) => {
    if (!sets.has(p.setID)) sets.set(p.setID, [])
    sets.get(p.setID)!.push(p)
  })
  return {
    info,
    board,
    products,
    all,
    sets,
    deals: deals.items,
    date: en.updatedAt,
    switchDay: en.priceSwitchDay,
  }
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
  const data = await cached(remote + 'history/' + (p.id % 256) + '.json')
  return data[String(p.id)]?.[key] || []
}
export async function offersFor(p: Product): Promise<{ finish: string; market: number; low: number }[]> {
  const data = await cached(api + (p.type === 'ja' ? 85 : 3) + '/sets/' + p.setID + '/pricing')
  const offers: Record<string, { market: number; low: number }> = data.prices[p.id]?.tcg || {}
  return Object.entries(offers).map(([finish, price]) => ({ finish, ...price }))
}
