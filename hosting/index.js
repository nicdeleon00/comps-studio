// Public edge reader and private publication gateway for Comps Studio.
// Only CI can publish releases. A complete release becomes visible in a single R2 put.
const allowed =
  /^(index\.html|mark\.svg|sunset\.png|art\/\d+\.jpg|assets\/[\w.-]+\.(js|css|woff2)|feed\/(index|index-ja|status|deals|board|sealed|history\/\d+)\.json)$/
const types = {
  html: 'text/html; charset=UTF-8',
  js: 'text/javascript; charset=UTF-8',
  css: 'text/css',
  woff2: 'font/woff2',
  json: 'application/json; charset=UTF-8',
  svg: 'image/svg+xml',
  png: 'image/png',
  jpg: 'image/jpeg',
}
const releaseID = /^\d{1,18}-\d{1,4}$/
const error = (status, message) =>
  Response.json({ error: message }, { status, headers: { 'Cache-Control': 'no-store' } })
const json = (v) => Response.json(v, { headers: { 'Cache-Control': 'no-store' } })
const getJSON = async (bucket, path) => (await bucket.get(path))?.json()
const prefix = (id) => 'releases/' + id + '/'
async function authorized(req, env) {
  const provided = req.headers.get('X-Studio-Key') || ''
  if (!env.STUDIO_PUBLISH_KEY || provided.length !== 64) return false
  const enc = new TextEncoder()
  const digest = async (s) => crypto.subtle.digest('SHA-256', enc.encode(s))
  const [a, b] = await Promise.all([digest(provided), digest(env.STUDIO_PUBLISH_KEY)])
  return crypto.subtle.timingSafeEqual(a, b)
}
async function subscription(req, bucket) {
  const auth = req.headers.get('Authorization') || ''
  if (!auth.startsWith('Bearer ') || auth.length > 4096) return error(401, 'Sign in')
  if (
    !req.headers.get('content-type')?.startsWith('application/json') ||
    Number(req.headers.get('content-length') || Infinity) > 2048
  )
    return error(400, 'Invalid request')
  const user = await fetch('https://fnjndkycbkfbzosqqswa.supabase.co/auth/v1/user', {
    redirect: 'error',
    headers: { authorization: auth, apikey: 'sb_publishable_hs7vVGS4xuL8N2teLuioGA_CH_5Teyp' },
  })
  if (!user.ok) return error(401, 'Sign in again')
  const { id } = await user.json()
  if (!/^[a-f0-9-]{36}$/.test(id)) return error(401, 'Invalid member')
  const path = 'subscriptions/' + id
  const body = await req.json().catch(() => null)
  if (new URL(req.url).pathname === '/stock/favorites') return favoriteData(bucket, id, body || {})
  if (!Array.isArray(body?.stores)) return error(400, 'Invalid stores')
  if (!body.stores.length) {
    await bucket.delete(path)
    return json({ ok: true })
  }
  const snapshot = await getJSON(bucket, 'stock.json')
  if (!snapshot?.pushReady) return error(503, 'Apple setup pending')
  const { token, stores, sandbox } = body
  if (
    typeof token !== 'string' ||
    !/^[a-f0-9]{64,256}$/.test(token) ||
    typeof sandbox !== 'boolean' ||
    !stores.every((n) => Number.isSafeInteger(n))
  )
    return error(400, 'Invalid subscription')
  const saved = (await getJSON(bucket, 'favorites/' + id))?.saved || {}
  if (!stores.every((n) => saved[n])) return error(400, 'Select favorite stores first')
  const old = await getJSON(bucket, path)
  if (
    old?.token === token &&
    old.sandbox === sandbox &&
    JSON.stringify(old.stores) === JSON.stringify(stores)
  )
    return json({ ok: true })
  await bucket.put(
    path,
    JSON.stringify({ token, stores, sandbox, since: Date.now(), revision: crypto.randomUUID() }),
  )
  return json({ ok: true })
}
async function manage(req, env, url) {
  if (!(await authorized(req, env))) return error(403, 'Forbidden')
  const bucket = env.BUCKET
  if (url.pathname === '/_studio/devices' && req.method === 'GET') {
    const list = await bucket.list({ prefix: 'subscriptions/', limit: 50 })
    if (list.truncated) return error(503, 'Device batch limit')
    const devices = await Promise.all(
      list.objects.map(async ({ key }) => ({ key, ...(await getJSON(bucket, key)) })),
    )
    const feed = await getJSON(bucket, 'stock.json')
    const fresh = { at: Date.now(), events: [...feed.events], stores: [...feed.stores] }
    const ids = new Set()
    for (const d of devices) {
      const p = await getJSON(bucket, 'favorites/' + d.key.slice('subscriptions/'.length))
      d.saved = p?.saved || {}
      d.stores = Object.keys(d.saved).map(Number)
      for (const id of d.stores) ids.add(id)
    }
    for (const id of ids) {
      if (feed.stores.some((s) => s.id === id)) continue
      const extra = await getJSON(bucket, 'shops/' + id)
      if (extra) {
        fresh.events.push(...extra.events)
        fresh.stores.push(extra.shop)
      }
    }
    for (const shop of fresh.stores) for (const i of shop.items) if (i.state) delete i.state.samples
    return json({ devices: devices.filter((d) => d.token), feed: fresh })
  }
  if (url.pathname === '/_studio/receipt' && req.method === 'POST') {
    const { key, revision, at, expired } = await req.json()
    if (!/^subscriptions\/[a-f0-9-]{36}$/.test(key) || !Number.isSafeInteger(at))
      return error(400, 'Invalid receipt')
    const entry = await bucket.get(key)
    if (!entry) return json({ ok: true })
    const device = await entry.json()
    if (device.revision === revision) {
      const value = expired ? { expired: true } : { ...device, since: Math.max(at, device.since) }
      await bucket.put(key, JSON.stringify(value), { onlyIf: { etagMatches: entry.etag } })
    }
    return json({ ok: true })
  }
  if (url.pathname === '/_studio/stock' && req.method === 'POST') {
    const data = await req.json()
    if (
      !Number.isSafeInteger(data?.at) ||
      Math.abs(Date.now() - data.at) > 900000 ||
      !Array.isArray(data.stores) ||
      !data.stores.length ||
      JSON.stringify(data).length > 1500000
    )
      return error(422, 'Invalid observation')
    const prior = await getJSON(bucket, 'stock.json')
    if ((prior?.at ?? 0) >= data.at) return error(409, 'Older observation')
    await bucket.put('stock.json', JSON.stringify(data))
    return json({ at: data.at })
  }
  const current = await getJSON(bucket, 'active.json')
  const id = url.searchParams.get('release')
  const path = url.searchParams.get('file') || ''
  if (req.method === 'GET' && url.pathname === '/_studio/active') return json(current || {})
  if (req.method === 'GET' && url.pathname === '/_studio/state' && current && /^state\/\d+$/.test(path)) {
    const part = await bucket.get(prefix(current.release) + path)
    return part
      ? new Response(part.body, { headers: { 'Cache-Control': 'no-store' } })
      : error(404, 'Snapshot missing')
  }
  if (req.method !== 'POST' || !releaseID.test(id)) return error(400, 'Invalid release')
  if (url.pathname === '/_studio/rollback') {
    if (!current?.previous || current.release !== id) return error(409, 'Stale release')
    if (!(await bucket.head(prefix(current.previous) + 'index.html'))) return error(422, 'Missing prior site')
    const restored = { ...current, web: current.previous }
    await bucket.put('active.json', JSON.stringify(restored))
    return json(restored)
  }
  if (url.pathname === '/_studio/clean') {
    if ([current?.release, current?.previous].includes(id)) return error(409, 'Retained')
    const objs = await bucket.list({ prefix: prefix(id), limit: 500 })
    if (objs.objects.length) await bucket.delete(objs.objects.map((x) => x.key))
    return json({ count: objs.objects.length })
  }
  if ([current?.release, current?.previous].includes(id)) return error(409, 'Read-only release')
  const base = prefix(id)
  if (url.pathname === '/_studio/stage' && (allowed.test(path) || /^state\/\d+$/.test(path))) {
    const content = await req.arrayBuffer()
    if (!content.byteLength || content.byteLength > 16 * 1024 * 1024)
      return error(400, 'Invalid asset length')
    const object = await bucket.put(base + path, content)
    return json({ bytes: object.size })
  }
  if (url.pathname === '/_studio/commit') {
    const manifest = await req.json()
    if ((current?.release || '') !== manifest.parent) return error(409, 'Another release has been published')
    const report = await getJSON(bucket, base + 'feed/status.json')
    if (
      report?.release !== id ||
      !report?.ok ||
      report.products < 50000 ||
      !Number.isSafeInteger(manifest.parts) ||
      manifest.parts < 1 ||
      manifest.parts > 50
    )
      return error(422, 'Verification failed')
    const { objects } = await bucket.list({ prefix: base, limit: 600 })
    const names = new Set(objects.map((o) => o.key.slice(base.length)))
    const required = [
      'index.html',
      'sunset.png',
      'mark.svg',
      ...['index', 'index-ja', 'sealed', 'board', 'deals', 'status'].map((n) => 'feed/' + n + '.json'),
      ...Array.from({ length: 256 }, (_, i) => 'feed/history/' + i + '.json'),
      ...Array.from({ length: manifest.parts }, (_, i) => 'state/' + i),
    ]
    if (required.some((p) => !names.has(p)) || manifest.files !== names.size)
      return error(422, 'Incomplete release')
    const active = {
      release: id,
      parts: manifest.parts,
      previous: current?.web || current?.release,
      retired: current?.web ? current.release : current?.previous,
      updated: Date.now(),
    }
    await bucket.put('active.json', JSON.stringify(active))
    return json(active)
  }
  return error(404, 'Unknown operation')
}
const hour = 3600000
// Each store/UPC has its own history. Keep at most one sample per 30 minutes.
export function observe(prev, count, at) {
  if (!Number.isSafeInteger(count) || count < 0 || count > 9999) throw Error('Invalid inventory')
  const samples = (prev?.samples || []).filter(([t]) => at - t <= 14 * 24 * hour)
  const last = samples.at(-1)
  if (last && at - last[0] < hour / 2) return prev
  const continuous = last && at - last[0] <= 4 * hour
  // Learn persistent floors from independent days. Retain through short zero dips.
  const bins = new Map()
  for (const [t, n] of samples) {
    if (!bins.has(n)) bins.set(n, [])
    bins.get(n).push(t)
  }
  const frequent = [...bins].filter(
    ([, ts]) => ts.length >= 6 && ts.at(-1) - ts[0] >= 48 * hour && ts.length >= samples.length * 0.25,
  )
  const floor = frequent.length ? Math.max(...frequent.map(([n]) => n)) : 0
  const baseline = Math.max(floor, prev?.stable ?? count)
  let stable = count,
    pending = null,
    rise = null
  if (continuous) {
    if (prev.rise && at - prev.rise.at <= 6 * hour && count > Math.max(floor, prev.rise.from))
      rise = prev.rise
    if (count > baseline) {
      if (prev.pending && count > prev.pending.from && at - prev.pending.at <= 4 * hour) {
        rise = { at, from: baseline }
      } else {
        stable = baseline
        pending = { from: baseline, at }
      }
    } else if (count < baseline && (last[1] >= baseline || count > last[1])) {
      stable = baseline
    }
  }
  return { samples: [...samples, [at, count]], at, count, stable, floor, pending, rise }
}
export function restocks(previous, data) {
  const events = (previous.events || []).filter((e) => data.at - e.at <= 31 * 24 * hour)
  for (const shop of data.stores) {
    const items = shop.items.filter((i) => i.state?.rise?.at === data.at).map((i) => i.upc)
    if (items.length && !events.some((e) => e.at === data.at && e.store === shop.id))
      events.push({ at: data.at, store: shop.id, items })
  }
  return events
}

// The scheduler can only request a pull. Caller input never supplies counts.
export function mergeCounts(snapshot, batch, now) {
  const at = batch?.at_ms
  if (!Number.isSafeInteger(at) || at > now + 60000 || now - at > 20 * 60000 || !batch?.counts)
    throw Error('No recent inventory')
  if (at <= snapshot.at) return snapshot
  let valid = 0
  const stores = snapshot.stores.map((shop) => ({
    ...shop,
    items: shop.items.map((item) => {
      const count = batch.counts[shop.id + ':' + item.upc]
      if (!Number.isSafeInteger(count) || count < 0 || count > 9999) return item
      valid++
      return { ...item, state: observe(item.state, count, at) }
    }),
  }))
  if (valid < 40) throw Error('Incomplete inventory')
  const next = { ...snapshot, at, stores }
  next.events = restocks(snapshot, next)
  return next
}
async function syncStock(bucket) {
  const source = await bucket.get('stock.json')
  if (!source) return error(503, 'Initial inventory pending')
  const snapshot = await source.json()
  if (Date.now() - snapshot.at < 30 * 60000) return json({ at: snapshot.at, changed: false })
  const lock = await bucket.get('stock-pull')
  if (lock && Date.now() - Number(await lock.text()) < 60000) return error(429, 'Already checking')
  const claim = await bucket.put('stock-pull', String(Date.now()), {
    onlyIf: lock ? { etagMatches: lock.etag } : { etagDoesNotMatch: '*' },
  })
  if (!claim) return error(409, 'Concurrent check')
  try {
    const r = await fetch(
      'https://fnjndkycbkfbzosqqswa.supabase.co/rest/v1/studio_dg_counts?select=at_ms,counts&id=eq.1',
      {
        headers: { apikey: 'sb_publishable_hs7vVGS4xuL8N2teLuioGA_CH_5Teyp' },
        redirect: 'error',
        signal: AbortSignal.timeout(10000),
      },
    )
    if (!r.ok) return error(502, 'Source ' + r.status)
    const next = mergeCounts(snapshot, (await r.json())[0], Date.now())
    if (next === snapshot) return json({ at: snapshot.at, changed: false })
    const result = await bucket.put('stock.json', JSON.stringify(next), {
      onlyIf: { etagMatches: source.etag },
    })
    if (!result) return error(409, 'Inventory changed during check')
    return json({ at: next.at, changed: true })
  } catch {
    return error(503, 'Fresh readings unavailable')
  }
}
export default {
  async fetch(req, env) {
    const url = new URL(req.url)
    if (req.method === 'GET' && (url.pathname === '/stock/area' || url.pathname === '/stock/store')) {
      const response =
        url.pathname === '/stock/area' ? await area(env.BUCKET, url) : await shopHistory(env.BUCKET, url)
      response.headers.set('Access-Control-Allow-Origin', '*')
      return response
    }

    if (req.method === 'POST' && url.pathname === '/stock/tick') return tickShops(env.BUCKET)
    if (url.pathname === '/stock/sync' && req.method === 'POST') return syncStock(env.BUCKET)
    if (['/stock/subscription', '/stock/favorites'].includes(url.pathname) && req.method === 'POST')
      return subscription(req, env.BUCKET)
    if (url.pathname === '/stock/key' && req.method === 'GET')
      return json({ key: (await vapidKeys(env.BUCKET)).publicKey })
    if (url.pathname === '/stock-worker.js')
      return new Response(stockWorker, {
        headers: { 'Content-Type': 'text/javascript', 'Cache-Control': 'no-cache' },
      })
    if (url.pathname === '/comps-icon.png')
      return new Response(
        Uint8Array.from(atob(iconData), (c) => c.charCodeAt(0)),
        { headers: { 'Content-Type': 'image/png' } },
      )
    if (url.pathname === '/app.webmanifest')
      return new Response(
        JSON.stringify({
          id: '/',
          name: 'Comps Studio',
          short_name: 'Comps',
          start_url: '/#stock',
          scope: '/',
          display: 'standalone',
          background_color: '#101113',
          theme_color: '#101113',
          icons: [{ src: '/comps-icon.png', sizes: '1024x1024', type: 'image/png' }],
        }),
        { headers: { 'Content-Type': 'application/manifest+json' } },
      )
    if (url.pathname.startsWith('/_studio/')) return manage(req, env, url)
    if (!['HEAD', 'GET'].includes(req.method)) return error(405, 'Read only')
    const path = url.pathname.slice(1) || 'index.html'
    if (path === 'feed/stock.json') {
      const snapshot = (await getJSON(env.BUCKET, 'stock.json')) ?? { at: 0, stores: [] }
      // Readers only need current counts. Keep the rolling sample window off mobile devices.
      if (!(await authorized(req, env))) {
        for (const store of snapshot.stores)
          for (const item of store.items) if (item.state) delete item.state.samples
      }
      const response = json(snapshot)
      response.headers.set('Access-Control-Allow-Origin', '*')
      return response
    }
    if (!allowed.test(path)) return error(404, 'Not found')
    const current = await getJSON(env.BUCKET, 'active.json')
    if (!current) return error(503, 'Initial market publication pending')
    const version =
      url.searchParams.get('release') ||
      (path.startsWith('feed/') ? current.release : current.web || current.release)
    if (![current.release, current.previous].includes(version)) return error(409, 'Reload to update')
    let object = await env.BUCKET.get(prefix(version) + path)
    if (!object && path.startsWith('assets/') && current.previous)
      object = await env.BUCKET.get(prefix(current.previous) + path)
    if (!object) return error(404, 'Not found')
    const headers = new Headers({
      'Content-Type': types[path.split('.').pop()],
      'Cache-Control': path.startsWith('assets/')
        ? 'public, max-age=31536000, immutable'
        : path.startsWith('art/') || path === 'sunset.png'
          ? 'public, max-age=86400'
          : 'no-cache',
      ETag: object.httpEtag,
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      'Permissions-Policy': 'camera=(),microphone=(),geolocation=(self)',
      'Content-Security-Policy':
        "default-src 'self'; img-src 'self' data: https://tcgplayer-cdn.tcgplayer.com; connect-src 'self' https://openapi.tcgtracking.com https://fnjndkycbkfbzosqqswa.supabase.co; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
    })
    if (path.startsWith('feed/')) headers.set('Access-Control-Allow-Origin', '*')
    if (req.headers.get('If-None-Match') === object.httpEtag)
      return new Response(null, { status: 304, headers })
    return new Response(req.method === 'HEAD' ? null : object.body, { headers })
  },
}

const dgSite = 'https://www.dollargeneral.com'
const miles = (a, b, c, d) =>
  7918 *
  Math.asin(
    Math.min(
      1,
      Math.sqrt(
        Math.sin(((a - c) * Math.PI) / 360) ** 2 +
          Math.cos((a * Math.PI) / 180) *
            Math.cos((c * Math.PI) / 180) *
            Math.sin(((b - d) * Math.PI) / 360) ** 2,
      ),
    ),
  )
async function mapLimit(list, n, fn) {
  const out = []
  let cursor = 0
  await Promise.all(
    Array.from({ length: Math.min(n, list.length) }, async () => {
      while (cursor < list.length) {
        const i = cursor++
        out[i] = await fn(list[i])
      }
    }),
  )
  return out
}
async function dgRead(path) {
  const res = await fetch(dgSite + path, { signal: AbortSignal.timeout(8500), redirect: 'error' })
  if (!res.ok) throw Error('Store unavailable')
  return res.text()
}
export function nearbyStores(zip, radius, places, grid) {
  if (!/^\d{5}$/.test(zip) || !places[zip]) return null
  const [city, state, lat, lon] = places[zip]
  const stores = []
  for (let y = Math.floor(lat) - 1; y <= Math.floor(lat) + 1; y++)
    for (let x = Math.floor(lon) - 2; x <= Math.floor(lon) + 2; x++) {
      for (const [id, address, postal, a, b] of grid[y + ',' + x] || []) {
        const distance = miles(lat, lon, a, b)
        if (distance <= radius) stores.push({ id, address, zip: postal, lat: a, lon: b, distance })
      }
    }
  return {
    zip,
    city,
    state,
    lat,
    lon,
    partial: false,
    stores: stores.sort((a, b) => a.distance - b.distance),
  }
}
async function area(bucket, url) {
  const zip = url.searchParams.get('zip') || ''
  const radius = url.searchParams.get('miles') === '10' ? 10 : 25
  const found = nearbyStores(zip, radius, zipPlaces, storeGrid)
  return found ? json(found) : error(400, 'Enter a valid US ZIP code.')
}
function publicShop(shop, events) {
  return {
    shop: {
      ...shop,
      items: shop.items.map(({ name, upc, state }) => ({
        name,
        upc,
        state: state && {
          count: state.count,
          at: state.at,
          rise: state.rise,
          pending: state.pending,
          floor: state.floor,
        },
        history: state?.samples || [],
      })),
    },
    events: events.filter((e) => e.store === shop.id),
  }
}
async function readShop(bucket, shop, base, old) {
  const at = Date.now()
  const key = 'shops/' + shop.id
  const lease = await bucket.get('lease/' + shop.id)
  if (lease && at - Number(await lease.text()) < 90000) return old
  const held = await bucket.put('lease/' + shop.id, String(at), {
    onlyIf: lease ? { etagMatches: lease.etag } : { etagDoesNotMatch: '*' },
  })
  if (!held) return old
  let valid = 0
  const items = await mapLimit(base.stores[0].items, 3, async ({ upc, name }) => {
    let state = old?.shop.items.find((i) => i.upc === upc)?.state
    try {
      const p = JSON.parse(await dgRead('/bin/omni/pickup/product/detail?store=' + shop.id + '&upc=' + upc))
      if (String(p.upc) === upc && /pok.mon/i.test(p.description)) {
        state = observe(state, p.availableStockStore, at)
        valid++
      }
    } catch {}
    return { upc, name, state }
  })
  if (valid < 4) return old
  const updated = { ...shop, items }
  const next = { at, shop: updated, events: restocks(old || {}, { at, stores: [updated] }) }
  await bucket.put(key, JSON.stringify(next))
  return next
}
async function shopHistory(bucket, url) {
  const id = Number(url.searchParams.get('id'))
  const base = await getJSON(bucket, 'stock.json')
  const home = base.stores.find((s) => s.id === id)
  if (home) return json(publicShop(home, base.events || []))
  const zip = url.searchParams.get('zip') || ''
  if (!Number.isSafeInteger(id) || id <= 0) return error(400, 'Invalid store')
  let latest = await getJSON(bucket, 'shops/' + id)
  const match = latest?.shop || (/^\d{5}$/.test(zip) && nearbyStores(zip, 25, zipPlaces, storeGrid)?.stores.find((s) => s.id === id))
  if (!match) return error(404, 'Search this ZIP again.')
  if (!latest || Date.now() - latest.at > hour) latest = await readShop(bucket, match, base, latest)
  if (!latest) return error(503, 'Inventory not available yet. Try again shortly.')
  const active = await bucket.head('tracked/' + id)
  if (!active || Date.now() - active.uploaded.getTime() > 6 * hour) await bucket.put('tracked/' + id, '1')
  return json(publicShop(latest.shop, latest.events))
}
async function tickShops(bucket) {
  const now = Date.now()
  const marker = await bucket.get('tick-shops')
  if (marker && now - Number(await marker.text()) < 50000) return json({ busy: true })
  if (
    !(await bucket.put('tick-shops', String(now), {
      onlyIf: marker ? { etagMatches: marker.etag } : { etagDoesNotMatch: '*' },
    }))
  )
    return json({ busy: true })
  const people = await profiles(bucket)
  const saved = new Set(people.flatMap((p) => Object.keys(p.saved)))
  const list = await bucket.list({ prefix: 'tracked/', limit: 500 })
  if (!saved.size && !list.objects.some(s=>now-s.uploaded.getTime()<7*24*hour)) return json({ checked: 0 })
  const base = await getJSON(bucket, 'stock.json')
  for (const s of base.stores) {
    if (saved.delete(String(s.id))) await notifyFavorites(bucket, people, s, now)
  }
  const recent = list.objects
    .filter((s) => now - s.uploaded.getTime() < 7 * 24 * hour)
    .map((o) => o.key.slice(8))
    .filter((id) => !saved.has(id))
  let checked = 0
  for (const [name, ids] of [
    ['favorite', [...saved].sort()],
    ['recent', recent.sort()],
  ]) {
    if (!ids.length) continue
    const position = 'track-position-' + name
    const cursor = (await getJSON(bucket, position)) || 0
    const take = Math.min(ids.length, 2)
    await bucket.put(position, JSON.stringify((cursor + take) % ids.length))
    for (let i = 0; i < take; i++) {
      const id = ids[(cursor + i) % ids.length]
      let old = await getJSON(bucket, 'shops/' + id)
      if (!old) continue
      if (now - old.at >= 55 * 60000) {
        old = await readShop(bucket, old.shop, base, old)
        checked++
      }
      if (saved.has(id)) await notifyFavorites(bucket, people, old.shop, Date.now())
    }
  }
  return json({ checked })
}

const stockWorker = String.raw`self.addEventListener('push',event=>{
 const data=event.data?.json()||{}
 const id=Number(data.store)
 event.waitUntil(self.registration.showNotification(data.title||'Comps Stock',{
   body:data.body,tag:'dg-'+id,icon:'/comps-icon.png',data:{id}
 }))
})
self.addEventListener('notificationclick',event=>{
 event.notification.close()
 const id=event.notification.data?.id
 event.waitUntil(clients.openWindow('/#stock'+(id?'/'+id:'')))
})`
const webEnc = new TextEncoder()
const b64url = (bytes) =>
  btoa(String.fromCharCode(...new Uint8Array(bytes)))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replaceAll('=', '')
async function vapidKeys(bucket) {
  const saved = await getJSON(bucket, 'private/push-v1')
  if (saved) return saved
  const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, [
    'sign',
    'verify',
  ])
  const jwk = await crypto.subtle.exportKey('jwk', pair.privateKey)
  const next = {
    publicKey: b64url(await crypto.subtle.exportKey('raw', pair.publicKey)),
    privateKey: jwk.d,
    subject: 'https://nicdeleon00.github.io/comps-studio/',
  }
  const created = await bucket.put('private/push-v1', JSON.stringify(next), {
    onlyIf: { etagDoesNotMatch: '*' },
  })
  return created ? next : getJSON(bucket, 'private/push-v1')
}
export function validSubscription(sub) {
  try {
    const url = new URL(sub.endpoint)
    return (
      url.protocol === 'https:' &&
      !url.port &&
      !url.username &&
      !url.password &&
      url.pathname.length > 10 &&
      /^(?:fcm\.googleapis\.com|web\.push\.apple\.com|(?:[a-z0-9-]+\.)*push\.services\.mozilla\.com|(?:[a-z0-9-]+\.)*notify\.windows\.com)$/.test(
        url.hostname,
      ) &&
      /^[A-Za-z0-9_-]{87}$/.test(sub.keys.p256dh) &&
      /^[A-Za-z0-9_-]{22}$/.test(sub.keys.auth)
    )
  } catch {
    return false
  }
}
async function notifyBrowser(bucket, sub, message) {
  const payload = await WebNotifier.buildPushPayload(
    { data: message, options: { ttl: 3600, urgency: 'high' } },
    sub,
    await vapidKeys(bucket),
  )
  const response = await fetch(sub.endpoint, {
    ...payload,
    redirect: 'error',
    signal: AbortSignal.timeout(9000),
  })
  if (response.ok) return 'sent'
  return [404, 410].includes(response.status) ? 'expired' : 'retry'
}
async function favoriteData(bucket, user, body) {
  const key = 'favorites/' + user
  const entry = await bucket.get(key)
  const profile = entry ? await entry.json() : { saved: {}, devices: {} }
  const home = await getJSON(bucket, 'stock.json')
  const now = Date.now()
  if (body.store !== undefined) {
    const id = body.store
    if (!Number.isSafeInteger(id) || id <= 0 || typeof body.favorite !== 'boolean')
      return error(400, 'Invalid favorite')
    if (body.favorite) {
      if (!home.stores.some((s) => s.id === id) && !(await bucket.head('shops/' + id)))
        return error(404, 'Open the store first')
      profile.saved[id] ??= now
    } else delete profile.saved[id]
  }
  if (body.device !== undefined) {
    if (!/^[a-f0-9-]{36}$/.test(body.device)) return error(400, 'Invalid device')
    if (body.subscription === null) delete profile.devices[body.device]
    else if (body.subscription) {
      if (!validSubscription(body.subscription)) return error(400, 'Unsupported subscription')
      profile.devices[body.device] = { sub: body.subscription, since: now }
    }
  }
  if (body.store !== undefined || body.subscription !== undefined) {
    const wrote = await bucket.put(key, JSON.stringify(profile), {
      onlyIf: entry ? { etagMatches: entry.etag } : { etagDoesNotMatch: '*' },
    })
    if (!wrote) return error(409, 'Favorites changed. Refresh and try again.')
  }
  const stores = await mapLimit(Object.keys(profile.saved), 4, async (id) => {
    const shop = home.stores.find((s) => s.id === Number(id)) || (await getJSON(bucket, 'shops/' + id))?.shop
    if (!shop) return null
    return {
      ...shop,
      items: shop.items.map(({ name, upc, state }) => ({
        name,
        upc,
        state: state && {
          at: state.at,
          count: state.count,
          rise: state.rise,
          pending: state.pending,
          floor: state.floor,
        },
      })),
    }
  })
  return json({
    stores: stores.filter(Boolean),
    pushReady: !!home.pushReady,
    enabled: !!profile.devices[body.device],
  })
}
async function profiles(bucket) {
  const result = []
  let cursor
  do {
    const page = await bucket.list({ prefix: 'favorites/', cursor, limit: 100 })
    for (const obj of page.objects) {
      const data = await getJSON(bucket, obj.key)
      if (data && Object.keys(data.saved).length) result.push({ key: obj.key, ...data })
    }
    cursor = page.truncated ? page.cursor : undefined
  } while (cursor)
  return result
}
export function eligibleRise(shop, since, now) {
  const items = shop.items.filter(
    ({ state: s }) =>
      s?.rise &&
      s.rise.at > since &&
      s.rise.at <= now &&
      now - s.rise.at <= 3 * hour &&
      now - s.at <= 3 * hour &&
      s.count > Math.max(s.floor, s.rise.from),
  )
  if (!items.length) return null
  const at = Math.max(...items.map((i) => i.state.rise.at))
  return {
    at,
    store: shop.id,
    title: 'Dollar General · Likely restock',
    body:
      shop.address +
      ' · ' +
      items
        .filter((i) => i.state.rise.at === at)
        .map((i) => i.name)
        .join(', '),
  }
}
async function notifyFavorites(bucket, people, shop, now) {
  for (const p of people) {
    if (!p.saved[shop.id]) continue
    for (const [device, d] of Object.entries(p.devices)) {
      const message = eligibleRise(shop, Math.max(p.saved[shop.id], d.since), now)
      if (!message) continue
      const key = 'delivered/' + p.key.slice(10) + '/' + device + '/' + shop.id
      const prior = await getJSON(bucket, key)
      if (prior?.at >= message.at) continue
      try {
        const status = await notifyBrowser(bucket, d.sub, message)
        if (status === 'sent') await bucket.put(key, JSON.stringify({ at: message.at }))
        if (status === 'expired') {
          const current = await bucket.get(p.key)
          const profile = await current.json()
          if (profile.devices[device]?.sub.endpoint === d.sub.endpoint) {
            delete profile.devices[device]
            await bucket.put(p.key, JSON.stringify(profile), { onlyIf: { etagMatches: current.etag } })
          }
        }
      } catch {
        console.warn('Web Push delivery failed for a favorite')
      }
    }
  }
}
