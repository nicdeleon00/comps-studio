import { setTimeout as wait } from 'node:timers/promises'
const source = 'https://openapi.tcgtracking.com/v1/'
const positive = (n) => typeof n === 'number' && Number.isFinite(n) && n > 0 && n < 1e7
const utc = (ms) => new Date(ms).toISOString().slice(0, 10)
const variant = (name) => name.replace(/\s/g, '').replace(/^./, (ch) => ch.toLowerCase())
async function read(url) {
  for (let n = 0; ; n++) {
    try {
      const response = await fetch(source + url, { signal: AbortSignal.timeout(17000) })
      if (!response.ok) throw Error('Open TCG ' + response.status + ' at ' + url)
      return await response.json()
    } catch (e) {
      if (n >= 2) throw e
      await wait((n + 1) * 1900)
    }
  }
}
export function skuTable(input, language) {
  const prices = {}
  for (const [id, rows] of Object.entries(input || {})) {
    if (!/^\d+$/.test(id)) continue
    for (const row of Object.values(rows)) {
      if (
        row.lng !== language ||
        !positive(row.mkt) ||
        typeof row.var !== 'string' ||
        !/^[a-zA-Z0-9 ][a-zA-Z0-9 ()-]*$/.test(row.var)
      )
        continue
      const v = variant(row.var)
      const map = (prices[id] ??= {})
      const p = (map[v] ??= { conditions: {}, name: row.var })
      if (row.cnd === 'NM') {
        p.market = row.mkt
        p.low = positive(row.low) ? row.low : null
        p.listings = row.cnt || 0
      } else if (['LP', 'MP', 'HP', 'DMG'].includes(row.cnd)) p.conditions[row.cnd] = row.mkt
    }
  }
  return prices
}
export function append(series, day, price) {
  if (!positive(price)) return
  if (series.at(-1)?.[0] === day) series.pop()
  if (series.at(-1)?.[0] > day) throw Error('Refusing to backdate history')
  series.push([day, price])
  // Retain daily samples for six months, weekly for two years and monthly thereafter.
  if (series.length > 195) {
    const keep = new Set()
    const today = Date.parse(day)
    for (let i = series.length - 1; i >= 0; i--) {
      const stamp = series[i][0]
      const age = (today - Date.parse(stamp)) / 86400000
      if (age < 180) continue
      const bucket = age < 730 ? Math.floor(Date.parse(stamp) / (7 * 86400000)) : stamp.slice(0, 7)
      if (keep.has(bucket)) series.splice(i, 1)
      keep.add(bucket)
    }
  }
}
export function change(series, days) {
  if (series?.length < 2 || !series?.length) return null
  const end = Date.parse(series.at(-1)[0])
  const start = series.find(([d]) => Date.parse(d) >= end - days * 86400000)
  return start?.[1] > 0 && end - Date.parse(start[0]) >= days * 86400000
    ? +(series.at(-1)[1] / start[1] - 1).toFixed(5)
    : null
}
export function gate({ total, passed, en, ja, sealed, previous, sourceTime }, now) {
  if (total < 550 || passed < total * 0.96) throw Error('Too many sets unavailable: ' + passed + '/' + total)
  for (const [key, value, floor] of [
    ['en', en, 18500],
    ['ja', ja, 15500],
    ['sealed', sealed, 1300],
  ]) {
    if (value < floor || value < (previous?.[key] || 0) * 0.88)
      throw Error('Insufficient ' + key + ' coverage: ' + value)
  }
  if (!Number.isFinite(sourceTime) || sourceTime < now - 60 * 3600000 || sourceTime > now + 3600000)
    throw Error('Provider clock stale or invalid')
}
export async function update(state, board, release, now = Date.now()) {
  const { en, ja, boxes, history } = state
  const day = utc(now),
    deals = [],
    candidates = [],
    errors = [],
    times = []
  const setsSeen = (state.catalogued ??= {})
  const queue = []
  const all = new Set([...en.cards, ...ja.cards, ...boxes.items].map((c) => c[0]))
  const status = { total: 0, passed: 0, en: 0, ja: 0, sealed: 0, previous: state.counts }
  const misses = [],
    noQuotes = []
  for (const [cat, index] of [
    [3, en],
    [85, ja],
  ]) {
    const manifest = await read(cat + '/sets')
    if (!Array.isArray(manifest.sets) || manifest.category_id !== cat) throw Error('Invalid set list')
    const tables = new Map()
    for (const row of index.cards) {
      if (!tables.has(row[2])) tables.set(row[2], [])
      tables.get(row[2]).push(row)
    }
    for (const set of manifest.sets) {
      if (
        !Number.isSafeInteger(set.id) ||
        !set.product_count ||
        !set.sku_count ||
        set.name?.startsWith('[Inactive]')
      )
        continue
      const sid = String(set.id)
      queue.push({
        cat,
        index,
        set,
        sid,
        cards: tables.get(sid) || [],
        sealed: cat === 3 ? boxes.items.filter((p) => p[3] === sid) : [],
      })
    }
  }
  status.total = queue.length
  async function sync({ cat, index, set, sid, cards, sealed }) {
    const direct = cat === 85 || Date.parse(set.skus_modified) < now - 48 * 3600000
    const sku = await read(cat + '/sets/' + sid + (direct ? '/pricing' : '/skus'))
    const timestamp = Date.parse(sku.updated)
    if (
      String(sku.set_id) !== sid ||
      !(direct ? sku.prices : sku.products) ||
      !Number.isFinite(timestamp) ||
      timestamp < now - 60 * 3600000 ||
      timestamp > now + 3600000
    )
      throw Error('Stale or invalid SKU response')
    const prices = direct ? {} : skuTable(sku.products, 'EN')
    if (direct)
      for (const [id, obj] of Object.entries(sku.prices)) {
        if (!/^\d+$/.test(id)) continue
        for (const [label, q] of Object.entries(obj.tcg || {})) {
          if (!positive(q.market) || !/^[a-zA-Z0-9 ][a-zA-Z0-9 ()-]*$/.test(label)) continue
          const group = (prices[id] ??= {})
          group[variant(label)] = { market: q.market, low: q.low, name: label, listings: 0 }
        }
      }
    if (!Object.keys(prices).length && (cards.length || sealed.length)) {
      noQuotes.push(sid)
      status.passed++
      return
    }
    const check = setsSeen[sid]
    const newProducts = Object.keys(prices).some((id) => !all.has(+id))
    if (
      newProducts &&
      (!check || check.modified !== set.products_modified || now - check.at > 7 * 86400000)
    ) {
      try {
        const data = await read(cat + '/sets/' + sid)
        if (String(data.set_id) !== sid || !Array.isArray(data.products)) throw Error()
        for (const p of data.products) {
          if (all.has(p.id) || !Number.isSafeInteger(p.id) || typeof p.name !== 'string' || !prices[p.id])
            continue
          const isCard = typeof p.number === 'string' && p.number.length > 0
          if (
            !isCard &&
            (cat !== 3 ||
              !/(booster (box|pack|bundle)|trainer box|premium collection|blister|collection box|display box|theme deck|\btin\b)/i.test(
                p.name,
              ))
          )
            continue
          if (!index.sets[sid])
            index.sets[sid] = [
              set.name.replace(/^\w+: /, ''),
              set.abbreviation || '',
              null,
              set.published_on,
              0,
            ]
          if (isCard) {
            const [num, total] = p.number.split('/')
            const row = [
              p.id,
              p.name.replace(/ - [A-Za-z0-9]+\/[A-Za-z0-9]+$/, ''),
              sid,
              num,
              total || null,
              p.rarity || null,
              [],
            ]
            cards.push(row)
            index.cards.push(row)
          } else {
            const row = [
              p.id,
              p.name,
              'Sealed',
              sid,
              null,
              null,
              'https://tcgplayer-cdn.tcgplayer.com/product/' + p.id + '_200w.jpg',
              null,
            ]
            sealed.push(row)
            boxes.items.push(row)
          }
          all.add(p.id)
        }
        setsSeen[sid] = { at: now, modified: set.products_modified }
      } catch {
        misses.push(sid)
      }
    }
    for (const row of cards) {
      const [id, name, , , , , variants] = row
      let seen = false
      for (const [v, price] of Object.entries(prices[id] || {})) {
        if (!price.market) continue
        seen = true
        const h = ((history[id] ??= {})[v] ??= [])
        append(h, day, price.market)
        let run = variants.find((t) => t[0] === v)
        if (!run) {
          run = [v, null, null, null, null]
          variants.push(run)
        }
        run[1] = price.market
        run[4] = change(h, 30) ?? change(h, 7)
        if (price.conditions) run[5] = price.conditions
        if (
          price.listings >= 4 &&
          price.market > 10 &&
          price.low > 0 &&
          price.low / price.market >= 0.6 &&
          price.low / price.market <= 0.83
        ) {
          deals.push({
            card: { id: 'tcg:' + id },
            kind: 'ask',
            price: price.low,
            value: price.market,
            variant: v,
            variantLabel: price.name,
            discount: 1 - price.low / price.market,
          })
        }
        const movement = change(h, 7)
        if (
          variants[0] === run &&
          movement &&
          Math.abs(movement) < 0.65 &&
          price.market >= 35 &&
          price.listings >= 5 &&
          name.length < 36 &&
          change(h, 30) != null
        )
          candidates.push({ id, score: Math.abs(movement) * Math.log(1 + price.market), up: movement > 0 })
      }
      if (seen) status[cat === 3 ? 'en' : 'ja']++
    }
    for (const row of sealed) {
      const price = Object.values(prices[row[0]] || {}).find((p) => p.market)
      if (!price) continue
      row[4] = price.market
      row[5] = price.low
      const line = ((history[row[0]] ??= {}).sealed ??= [])
      append(line, day, price.market)
      row[7] = change(line, 30) ?? change(line, 7)
      status.sealed++
    }
    times.push(timestamp)
    status.passed++
  }
  await Promise.all(
    Array.from({ length: 6 }, async () => {
      while (queue.length) {
        const job = queue.shift()
        try {
          await sync(job)
        } catch (e) {
          errors.push([job.sid, e.message])
        }
        if ((queue.length + 1) % 100 === 0) console.log('Sets remaining:', queue.length)
        await wait(275)
      }
    }),
  )
  status.sourceTime = times.sort((a, b) => a - b)[Math.floor(times.length / 2)]
  console.log('Validation', status, 'warnings', errors.slice(0, 6))
  gate(status, now)
  if (!deals.length) throw Error('No deal observations')
  en.updatedAt = ja.updatedAt = boxes.updatedAt = now
  state.counts = { en: status.en, ja: status.ja, sealed: status.sealed }
  const sorted = candidates.sort((a, b) => b.score - a.score || a.id - b.id)
  const up = sorted.filter((v) => v.up),
    down = sorted.filter((v) => !v.up)
  const ranked = []
  for (let i = 0; i < 6; i++) ranked.push(up[i]?.id, down[i]?.id)
  board.movers = [...new Set([...ranked.filter(Boolean), ...board.movers])].slice(0, 12)
  board.spotlight = dailyArt(en.cards, now, board.spotlight)
  for (const id of [...board.spotlight, ...board.movers, ...Object.keys(board.history)])
    if (history[id]) board.history[id] = history[id]
  const items = deals
    .sort((a, b) => b.discount * Math.log(b.value) - a.discount * Math.log(a.value))
    .slice(0, 200)
  const report = {
    ok: true,
    release,
    updatedAt: now,
    providerAt: status.sourceTime,
    products: all.size,
    prices: state.counts,
    sets: status.total,
    successful: status.passed,
    carriedSets: [...noQuotes, ...errors.map((e) => e[0])],
    noQuotes: noQuotes.length,
    metadataPending: misses.length,
    source: 'Open TCG API',
  }
  return { report, deals: { items }, board }
}

export function dailyArt(cards, now, fallback) {
  // Step through a stable permutation of illustrated prints, independent of the market.
  const pool = cards
    .filter((c) => c[5] === 'Illustration Rare' && /^[A-Za-z]{3,9}$/.test(c[1]) && c[6]?.length)
    .sort((a, b) => ((a[0] * 7919) % 104729) - ((b[0] * 7919) % 104729) || a[0] - b[0])
  if (pool.length < 4) return fallback
  const day = Math.floor(now / 86400000)
  const picks = [],
    names = new Set()
  for (let i = 0; i < pool.length && picks.length < 4; i++) {
    const [id, name] = pool[(day + i) % pool.length]
    if (!names.has(name)) {
      picks.push(id)
      names.add(name)
    }
  }
  return picks.length === 4 ? picks : fallback
}
