import { test } from 'node:test'
import assert from 'node:assert/strict'
import { observe } from '../tools/stock.mjs'
const hour = 3600000
const series = (...readings) => readings.reduce((state, n, i) => observe(state, n, i * hour), null)
test('stale shelf count survives corrections and one-off spikes', () => {
  const history = Array(52).fill(5)
  assert.equal(series(...history, 0, 0, 5, 5).rise, null)
  assert.equal(series(...history, 10, 5).rise, null)
  assert.equal(series(...history, 10, 9).rise.from, 5)
  assert.equal(series(...history, 10, 9, 5).rise, null)
  assert.equal(series(0, 3, 3).rise.from, 0)
  assert.equal(series(0, 3, 3, 3, 3, 3, 3, 3, 3, 3).rise, null)
})
test('no initial, duplicate, invalid or after-outage signals', () => {
  assert.equal(series(4).rise, null)
  assert.equal(observe(series(0, 7), 7, hour + 1).rise, null)
  assert.equal(observe(series(0, 7), 7, hour * 9).rise, null)
  assert.throws(() => observe(series(7), null, hour))
  assert.equal(series(6, 0, 6, 6).rise, null)
})

test('recurring phantom counts are learned even with repeated zero resets', () => {
  const history = Array.from({ length: 80 }, (_, i) => (i % 4 < 2 ? 0 : 5))
  assert.equal(series(...history, 0, 0, 5, 5).rise, null)
  assert.equal(series(...history, 0, 0, 5, 5, 12, 11).rise.from, 5)
})

import { restocks, matches, deliver } from '../tools/notify.mjs'
import gateway from '../hosting/index.js'
test('one push for two products, excludes far stores, expired, pre-subscription and replay', async () => {
  const at = 10 * hour
  const items = ['a', 'b'].map((upc) => ({ upc, name: upc, state: { at, rise: { at } } }))
  const data = {
    at,
    stores: [
      { id: 1, address: 'A', items },
      { id: 2, address: 'B', items },
    ],
  }
  data.events = restocks({}, data)
  assert.equal(data.events.length, 2)
  assert.deepEqual(restocks(data, data), data.events)
  const device = { token: 'test', stores: [1], since: at - 1 }
  assert.equal(matches(device, data).length, 1)
  assert.equal(matches({ ...device, stores: [3] }, data).length, 0)
  assert.equal(matches(device, { ...data, at: at + 4 * hour }).length, 0)
  let calls = 0
  const api = async (path, body) => {
    if (path === 'devices') return [device]
    device.since = body.at
  }
  const fake = async (d, events) => {
    calls++
    assert.deepEqual(events[0].names, ['a', 'b'])
    return 200
  }
  await deliver(data, null, api, fake)
  assert.equal(calls, 0)
  await deliver(data, 'test', api, fake)
  await deliver(data, 'test', api, fake)
  assert.equal(calls, 1)
  assert.equal(matches(device, data).length, 0)
})
test('unauthenticated requests cannot write or list push subscriptions', async () => {
  const req = (path, method) => gateway.fetch(new Request('https://example.org/' + path, { method }), {})
  assert.equal((await req('stock/subscription', 'POST')).status, 401)
  assert.equal((await req('_studio/devices', 'GET')).status, 403)
  assert.equal((await req('_studio/receipt', 'POST')).status, 403)
})

import { nearbyStores, mergeCounts } from '../hosting/index.js'
test('ZIP search filters by distance, sorts stores and preserves leading zeros', () => {
  const grid = {
    '32,-98': [
      [10, 'Far', '01001', 32.8, -97.3],
      [2, 'Near', '01001', 32.61, -97.3],
      [20, 'Outside', '01001', 32.99, -97.3],
    ],
  }
  const places = { '01001': ['Test', 'TX', 32.6, -97.3] }
  assert.equal(nearbyStores('foo', 25, places, grid), null)
  assert.deepEqual(
    nearbyStores('01001', 10, places, grid).stores.map((s) => s.id),
    [2],
  )
  assert.deepEqual(
    nearbyStores('01001', 25, places, grid).stores.map((s) => s.id),
    [2, 10],
  )
})
test('scheduled refresh rejects stale replies and preserves missed readings', () => {
  const now = 4 * hour
  const state = observe(null, 2, now - hour)
  const data = {
    at: now - hour,
    stores: [{ id: 1, items: Array.from({ length: 41 }, (_, id) => ({ upc: String(id), state })) }],
  }
  const batch = {
    at_ms: now,
    counts: Object.fromEntries(Array.from({ length: 40 }, (_, i) => ['1:' + i, 4])),
  }
  assert.throws(() => mergeCounts(data, { at_ms: now, counts: {} }, now))
  assert.throws(() => mergeCounts(data, batch, now + hour))
  const fresh = mergeCounts(data, batch, now)
  assert.equal(fresh.stores[0].items[40].state.at, now - hour)
  assert.equal(fresh.stores[0].items[0].state.at, now)
  assert.equal(fresh.events.length, 0)
  assert.equal(mergeCounts(fresh, batch, now), fresh)
  assert.equal(mergeCounts(fresh, { ...batch, at_ms: now + hour }, now + hour).events.length, 1)
})
