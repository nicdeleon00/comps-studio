import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { readCollection } from '../web/import.ts'
import {
  catalog,
  findProducts,
  quote,
  inputMoney,
  emptyBook,
  sell,
  undo,
  parseBook,
  csv,
  totals,
  windowed,
  movement,
} from '../web/model.ts'

const local = (key) => JSON.parse(readFileSync('public/feed/' + key + '.json', 'utf8'))
const en = local('index'),
  jp = local('index-ja'),
  sealed = local('sealed'),
  board = local('board')
const products = catalog(en, jp, sealed)
const all = [...products.values()]
const lot = {
  product: 517045,
  id: 'A',
  condition: 'NM',
  variant: 'holofoil',
  paid: 15001,
  count: 2,
  binder: 'Scarlet',
  grade: '',
  added: 1700000000000,
}
test('catalog includes every distinct product and featured artwork', () => {
  assert.equal(products.size, en.cards.length + jp.cards.length + sealed.items.length)
  for (const id of [...board.spotlight, ...board.movers, ...board.en, ...board.sealed, ...board.ja]) {
    assert.ok(products.has(id))
    assert.ok(board.art.includes(id))
    assert.ok(readFileSync('public/art/' + id + '.jpg').length > 2000)
  }
})
test('name, collector and set searches', () => {
  assert.equal(findProducts(all, 'umbreon 215/203', 'en')[0].id, 246723)
  assert.equal(findProducts(all, 'Pikachu ex 132/106', 'ja')[0].id, 587699)
  assert.equal(findProducts(all, 'evolving skies booster box', 'sealed')[0].id, 242436)
  assert.ok(findProducts(all, 'SSP 238', 'en').some((c) => c.id === 590027))
})
test('integer cents and missing inputs', () => {
  assert.equal(inputMoney('10.03'), 1003)
  assert.equal(inputMoney('0.5'), 50)
  assert.equal(inputMoney('0'), 0)
  for (const bad of ['1.234', '1e5', '-1', '', '0xA', 'Infinity']) assert.equal(inputMoney(bad), undefined)
})
test('matching print and condition only, user-graded estimate kept separate', () => {
  const card = products.get(726510)
  const variation = { ...lot, product: card.id, variant: 'normal', condition: 'LP' }
  const run = card.variants.find((v) => v[0] === 'normal')
  assert.equal(quote(card, variation), run[5]?.LP == null ? undefined : Math.round(run[5].LP * 100))
  assert.equal(quote(card, { ...variation, variant: 'missing' }), undefined)
  assert.equal(quote(card, { ...variation, condition: 'Graded' }), undefined)
  assert.equal(quote(card, { ...variation, condition: 'Graded', value: 1800 }), 1800)
})
test('portfolio separates unknown market values from missing cost basis', () => {
  let p = quote(products.get(lot.product), lot)
  let t = totals([lot, { ...lot, paid: undefined }, { ...lot, condition: 'Graded' }], products)
  assert.deepEqual(t, { price: 4 * p, count: 6, gain: (p - 15001) * 2, unknown: 2, basis: 2 })
})
test('partial sales, inventory integrity and idempotent reversal', () => {
  let b = { ...emptyBook(), lots: [lot] }
  let patch = sell(b, 'A', 1, 27500, 3575)
  assert.equal(b.lots[0].count, 2)
  assert.equal(patch.lots[0].count, 1)
  assert.equal(patch.sales[0].lot.count, 1)
  const id = patch.sales[0].id
  const restored = undo(undo(patch, id), id)
  assert.equal(totals(restored.lots, products).count, 2)
  assert.equal(restored.sales.length, 0)
  for (const q of [-1, 0, 3, 1.5]) assert.throws(() => sell(b, 'A', q, 125, 1))
  assert.throws(() => sell(b, 'A', 1, -1, 0))
})
test('cross-device JSON round trip and malformed backups', () => {
  const b = sell({ ...emptyBook(), lots: [lot], watch: { 517045: 31000 } }, 'A', 1, 30000, 3400)
  assert.deepEqual(parseBook(JSON.stringify(b)), b)
  for (const invalid of [
    { ...b, lots: [lot, lot] },
    { ...b, lots: [{ ...lot, count: 0 }] },
    { ...b, watch: { 517045: -1 } },
    { ...b, version: 2 },
  ]) {
    assert.throws(() => parseBook(JSON.stringify(invalid)))
  }
})
test('history uses calendar days and gaps remain visible', () => {
  let data = [
    ['2026-02-20', 2],
    ['2026-02-28', 10],
    ['2026-03-07', 15],
  ]
  assert.equal(movement(windowed(data, 7)), 0.5)
  assert.equal(movement(windowed(data, 1)), undefined)
  assert.deepEqual(windowed(data, 0), data)
  assert.equal(movement([]), undefined)
})
test('CSV protects workbook cells and escapes quotes', () => {
  assert.equal(csv([['=B1', 'a"b', 5]]), '"\'=B1","a""b","5"')
})
test('old Comps CSV accepts quoted text and BOM, rejects unknown and ambiguous holdings', () => {
  const data =
    '\uFEFFComps ID,Name,Printing,Condition,Quantity,Grader,Grade,My value,Paid each,Notes,Market value each\r\n' +
    'tcg:517045,Charizard ex,Holofoil,NM,3,PSA,10,420.05,99.01,"Two lines\nwith commas, too",9999\r\n' +
    'tcg:726510,Masquerain,Standard,NM,1,,,,,,\n' +
    'tcg:000000,Mystery card,Standard,NM,1,,,,,,'
  const b = readCollection(data, products)
  assert.equal(b.accepted.length, 1)
  assert.equal(b.rejected.length, 2)
  assert.equal(b.accepted[0].value, 42005)
  assert.equal(b.accepted[0].paid, 9901)
  assert.equal(b.accepted[0].grade, 'PSA 10')
  assert.equal(b.accepted[0].count, 3)
})
test('collection imports refuse a sale file and unsupported languages', () => {
  assert.throws(() => readCollection('Product ID,Gross,Sold\n517045,500,2026-12-26', products))
  assert.equal(readCollection('Product ID,Language\n517045,Japanese', products).rejected.length, 1)
})
