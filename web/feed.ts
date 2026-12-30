import { catalog } from './model.ts'
import type { IndexFile, BoxFile, Deal, Point, Product, Board } from './model.ts'
import { pages, studio } from './host.ts'
const remote = pages ? new URL('./feed/', location.href).href : studio + '/feed/'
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
type Files = [IndexFile, IndexFile, BoxFile, { items: Deal[] }, Board]
type Status = {
  release: string
  updatedAt: number
  providerAt: number
  successful: number
  sets: number
  carriedSets: string[]
  noQuotes?: number
}
const cacheName = 'studio-prices-v1'
const cacheKey = remote + 'last-complete'
async function snapshot(
  info: Status | null,
  url: string,
  version: string,
): Promise<{ files: Files; offline: boolean; info: Status | null }> {
  let cache: Cache | undefined
  if (info)
    try {
      cache = await caches.open(cacheName)
    } catch {}
  const stored = await cache?.match(cacheKey).catch(() => undefined)
  if (stored?.headers.get('X-Release') === info?.release && stored)
    return { ...(await stored.json()), offline: false }
  const files: Files = (await Promise.all(
    ['index', 'index-ja', 'sealed', 'deals', 'board'].map((k) => json(url + k + '.json' + version)),
  )) as Files
  return { files, info, offline: false }
}
export async function load(live: boolean, preview?: (market: ReturnType<typeof assemble>) => void) {
  const online = pages || live || location.hostname.endsWith('.chatgpt.site')
  const url = online ? remote : './feed/'
  let result: Awaited<ReturnType<typeof snapshot>>
  try {
    const status = online ? json(url + 'status.json').catch(() => null) : null
    let warm: ReturnType<typeof assemble> | undefined
    if (online && preview && 'caches' in window) {
      try {
        const saved = await (await caches.open(cacheName)).match(cacheKey)
        if (saved) {
          const data = await saved.json()
          if (data.info?.release && saved.headers.get('X-Release') === data.info.release) {
            warm = assemble({ ...data, offline: true })
            preview(warm)
          }
        }
      } catch {}
    }
    const current: Status | null = await status
    if (online && !current) {
      if (warm) return warm
      throw Error('No release information')
    }
    if (warm && current && warm.info?.release === current.release) return { ...warm, offline: false }
    result = await snapshot(current, url, current ? '?release=' + encodeURIComponent(current.release) : '')
  } catch (err) {
    if (!online || !('caches' in window)) throw err
    const saved = await (await caches.open(cacheName)).match(cacheKey)
    if (!saved) throw err
    result = { ...(await saved.json()), offline: true }
  }
  return assemble(result)
}
function assemble(result: Awaited<ReturnType<typeof snapshot>>) {
  const { files, info, offline } = result
  const [en, ja, boxes, deals, board] = files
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
  if (info && !offline && 'caches' in window) {
    void caches
      .open(cacheName)
      .then(async (cache) => {
        if ((await cache.match(cacheKey))?.headers.get('X-Release') !== info.release)
          await cache.put(
            cacheKey,
            new Response(JSON.stringify({ files, info }), { headers: { 'X-Release': info.release } }),
          )
      })
      .catch(() => {})
  }
  const sets = new Map<string, Product[]>()
  all.forEach((p) => {
    if (!sets.has(p.setID)) sets.set(p.setID, [])
    sets.get(p.setID)!.push(p)
  })
  return {
    offline,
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
export async function historyFor(p: Product, key: string, release?: string): Promise<Point[]> {
  const data = await cached(
    remote + 'history/' + (p.id % 256) + '.json' + (release ? '?release=' + encodeURIComponent(release) : ''),
  )
  return data[String(p.id)]?.[key] || []
}
export async function offersFor(p: Product): Promise<{ finish: string; market: number; low: number }[]> {
  const data = await cached(api + (p.type === 'ja' ? 85 : 3) + '/sets/' + p.setID + '/pricing')
  const offers: Record<string, { market: number; low: number }> = data.prices[p.id]?.tcg || {}
  return Object.entries(offers).map(([finish, price]) => ({ finish, ...price }))
}
