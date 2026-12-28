import test from 'node:test'
import assert from 'node:assert/strict'
import { append, change, gate, skuTable } from '../tools/provider.mjs'
test('daily history replaces reruns and refuses a backdated update', () => {
  const h = [['2026-12-01', 100]]
  append(h, '2026-12-08', 102)
  append(h, '2026-12-08', 110)
  append(h, '2026-12-08', null)
  assert.equal(h.length, 2)
  assert.equal(change(h, 7), 0.1)
  assert.equal(change(h, 30), null)
  assert.throws(() => append(h, '2026-12-02', 1))
})
test('unavailable, stale or incomplete provider results prevent publication', () => {
  const now = Date.now()
  const ok = {
    total: 680,
    passed: 677,
    en: 27500,
    ja: 18800,
    sealed: 2300,
    previous: { en: 27500, ja: 18800, sealed: 2300 },
    sourceTime: now,
  }
  gate(ok, now)
  for (const fault of [
    { passed: 600 },
    { ja: 16000 },
    { sealed: 0 },
    { en: 21000 },
    { sourceTime: now - 86400000 * 3 },
  ])
    assert.throws(() => gate({ ...ok, ...fault }, now))
})
test('SKU source keeps pricing separate by language, condition and finish', () => {
  const row = { lng: 'EN', var: 'Holofoil', cnd: 'NM', mkt: 200 }
  const prices = skuTable(
    {
      55: {
        a: row,
        b: { ...row, cnd: 'LP', mkt: 70 },
        c: { ...row, lng: 'JP', mkt: 50 },
        d: { ...row, var: 'Reverse Holofoil', mkt: 4 },
      },
    },
    'EN',
  )
  assert.equal(prices[55].holofoil.market, 200)
  assert.equal(prices[55].holofoil.conditions.LP, 70)
  assert.equal(prices[55].reverseHolofoil.market, 4)
})
