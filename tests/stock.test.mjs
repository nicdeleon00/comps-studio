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
