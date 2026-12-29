import { test } from 'node:test'
import assert from 'node:assert/strict'
import gateway, { eligibleRise, validSubscription } from '../hosting/index.js'
import { buildPushPayload } from '@block65/webcrypto-web-push'
const now = Date.now()
const shop = {
  id: 99,
  address: 'Sample',
  items: [
    { name: 'Tin', upc: '123', state: { count: 7, at: now, floor: 4, rise: { at: now - 500, from: 4 } } },
  ],
}
test('alerts require a recent confirmed rise after saving, still above the floor', () => {
  assert.equal(eligibleRise(shop, now, now), null)
  assert.equal(eligibleRise(shop, 0, now + 4 * 3600000), null)
  assert.equal(eligibleRise(shop, 0, now).store, 99)
  const flat = structuredClone(shop)
  flat.items[0].state.count = 4
  assert.equal(eligibleRise(flat, 0, now), null)
  assert.equal(validSubscription({ endpoint: 'https://example.org/send/xxxxxxxxxxx' }), false)
})
test('account privacy, permanent monitoring after a week, removal and Web Push encryption', async (t) => {
  const items = new Map()
  const bucket = {
    async get(k) {
      return items.has(k)
        ? { etag: '1', text: async () => items.get(k), json: async () => JSON.parse(items.get(k)) }
        : null
    },
    async head(k) {
      return this.get(k)
    },
    async list({ prefix }) {
      return {
        objects: [...items.keys()]
          .filter((k) => k.startsWith(prefix))
          .map((key) => ({ key, uploaded: new Date(0) })),
      }
    },
    async put(k, v) {
      items.set(k, v)
      return { etag: '1' }
    },
  }
  await bucket.put('stock.json', JSON.stringify({ stores: [], events: [], at: now }))
  await bucket.put('shops/99', JSON.stringify({ shop, at: now, events: [] }))
  await bucket.put('tracked/99', '1')
  const request = (path, user, body = {}) =>
    gateway.fetch(
      new Request('https://example.org/stock/' + path, {
        method: 'POST',
        body: JSON.stringify(body),
        headers: {
          authorization: 'Bearer ' + user,
          'Content-Type': 'application/json',
          'Content-Length': String(JSON.stringify(body).length),
        },
      }),
      { BUCKET: bucket },
    )
  const toggle = async (user, body) => await (await request('favorites', user, body)).json()
  const keys = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits'])
  const sub = {
    endpoint: 'https://fcm.googleapis.com/fcm/send/fixture',
    keys: {
      auth: Buffer.from(crypto.getRandomValues(new Uint8Array(16))).toString('base64url'),
      p256dh: Buffer.from(await crypto.subtle.exportKey('raw', keys.publicKey)).toString('base64url'),
    },
  }
  let sent = 0
  globalThis.WebNotifier = { buildPushPayload }
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    if (url === sub.endpoint) {
      assert.equal(options.headers['content-encoding'], 'aes128gcm')
      assert.match(options.headers.authorization, /^vapid /)
      sent++
      return new Response(null, { status: 201 })
    }
    assert(url.endsWith('/auth/v1/user'))
    return Response.json({
      id: options.headers.authorization.endsWith('a') ? 'a'.repeat(36) : 'b'.repeat(36),
    })
  })
  assert.equal((await toggle('a', { store: 99, favorite: true })).stores.length, 1)
  assert.equal((await toggle('b')).stores.length, 0)
  assert.equal((await toggle('a', { device: crypto.randomUUID(), subscription: sub })).enabled, true)
  const current = JSON.parse(items.get('favorites/' + 'a'.repeat(36)))
  current.saved[99] = 0 + 1
  Object.values(current.devices)[0].since = 1
  await bucket.put('favorites/' + 'a'.repeat(36), JSON.stringify(current))
  await request('tick', 'a')
  assert.equal(sent, 1)
  items.delete('tick-shops')
  await request('tick', 'a')
  assert.equal(sent, 1)
  assert.equal((await toggle('a', { store: 99, favorite: false })).stores.length, 0)
  delete globalThis.WebNotifier
})
