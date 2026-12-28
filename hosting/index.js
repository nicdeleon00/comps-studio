// Public edge reader and private publication gateway for Comps Studio.
// Only CI has write access. A complete release becomes visible in a single R2 put.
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
    stores.length > snapshot.stores.length ||
    !stores.every((n) => snapshot.stores.some((s) => s.id === n))
  )
    return error(400, 'Invalid subscription')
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
    return json(devices.filter((d) => d.token))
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
export default {
  async fetch(req, env) {
    const url = new URL(req.url)
    if (url.pathname === '/stock/subscription' && req.method === 'POST') return subscription(req, env.BUCKET)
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
