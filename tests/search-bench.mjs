import { readFileSync } from 'node:fs'
import { catalog, findProducts } from '../web/model.ts'
const feed = (key) => JSON.parse(readFileSync('public/feed/' + key + '.json', 'utf8'))
const all = [...catalog(feed('index'), feed('index-ja'), feed('sealed')).values()]
const queries = [
  'umbreon',
  'dragon',
  'charizard 199/165',
  'pikachu',
  'ex',
  'char',
  'jungle',
  '151',
  'mew',
  'energy',
  'team rocket',
  'holo',
  'pika',
  'base set',
  'box',
  'eevee',
  'trainer',
  'gyarados',
  'trainer box',
  'promo',
  'gengar',
  'lucario',
  'arceus',
  'snorlax',
  'blastoise',
  'mewtwo',
  'dragonite',
  'ninetales',
  'alakazam',
  'rainbow',
  'vmax',
  'ancient',
  'rival',
  'booster',
  'destined',
  'shadow',
  'mega',
  'squirtle',
  'skyridge',
  'rocket',
  'zapdos',
  'articuno',
  'sylveon',
  'latios',
  'greninja',
  'sun',
  'evolving skies',
  'elite',
  'prismatic',
  'charmander',
]
for (const fn of [
  ...(process.argv.includes('--compare') ? [(await import('../.work/before.ts')).findProducts] : []),
  findProducts,
]) {
  for (const q of queries.slice(0, 5)) fn(all, q, 'all')
  const times = queries
    .map((q) => {
      const t = performance.now()
      fn(all, q, 'all')
      return [performance.now() - t, q]
    })
    .sort((a, b) => a[0] - b[0])
  console.log(
    all.length,
    'products',
    times.length,
    'queries, median',
    times[24][0].toFixed(1),
    'ms, p95',
    times[47][0].toFixed(1),
    'ms, slowest',
    times[49],
  )
}
