import { test } from 'node:test'
import assert from 'node:assert/strict'
import { dailyArt } from '../tools/provider.mjs'
test('art is stable each day and rotates without looking at price', () => {
  const cards = Array.from('abcdef', (n, i) => [i, n + 'mon', 0, 0, 0, 'Illustration Rare', [1]])
  assert.deepEqual(dailyArt(cards, 0), dailyArt(cards.reverse(), hour))
  assert.notEqual(dailyArt(cards, 0)[0], dailyArt(cards, 24 * hour)[0])
})
const hour = 3600000
