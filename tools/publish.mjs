import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { gzipSync, gunzipSync } from 'node:zlib'
import { update } from './provider.mjs'

const local = process.argv.includes('--dry-run')
const release = local ? '1-1' : process.env.GITHUB_RUN_ID + '-' + process.env.GITHUB_RUN_ATTEMPT
if (!local && !/^\d+-\d+$/.test(release)) throw Error('Use the market workflow or --dry-run')
const fromSeed = async (name) => JSON.parse(await readFile('public/feed/' + name + '.json'))
const backup = !local
const active = {}
let state
if (backup) {
  const prior = await fetch('https://nicdeleon00.github.io/comps-studio/feed/market.gz', {
    signal: AbortSignal.timeout(60000), redirect: 'error',
  })
  if (!prior.ok) throw Error('No verified GitHub baseline')
  state = JSON.parse(gunzipSync(Buffer.from(await prior.arrayBuffer())))
  // Add verified Japanese pack and box IDs once. The normal set refresh
  // updates their quotes and histories without replacing last good prices.
  const seen = new Set([...state.en.cards,...state.ja.cards,...state.boxes.items].map(p=>p[0]))
  for(const p of (await fromSeed('sealed')).items){
    if(state.ja.sets[p[3]] && !seen.has(p[0])){
      state.boxes.items.push(p)
      seen.add(p[0])
    }
  }
  active.release = state.release
  if (!active.release || !state.history) throw Error('Invalid GitHub baseline')
} else {
  state = {
    en: await fromSeed('index'),
    ja: await fromSeed('index-ja'),
    boxes: await fromSeed('sealed'),
    history: JSON.parse(gunzipSync(await readFile('tools/baseline.json.gz'))),
  }
}
console.log('Starting from', active.release || 'bundled price history')
const seed = await fromSeed('board')
for (const [id, history] of Object.entries(seed.history)) if (!active.release) state.history[id] = history
const { board, deals, report } = await update(state, seed, release)
console.log('Market report', report)
const root = local ? '.work/market' : 'dist'
await mkdir(root + '/feed/history', { recursive: true })
const shards = Array.from({ length: 256 }, () => ({}))
for (const [id, history] of Object.entries(state.history)) shards[Number(id) % 256][id] = history
for (const [name, value] of Object.entries({
  index: state.en,
  'index-ja': state.ja,
  sealed: state.boxes,
  deals,
  board,
  status: report,
}))
  await writeFile(root + '/feed/' + name + '.json', JSON.stringify(value))
for (const [i, value] of shards.entries())
  await writeFile(root + '/feed/history/' + i + '.json', JSON.stringify(value))
if (!local) {
  const { en, ja, boxes, history, counts } = state
  await writeFile('.pages-market.gz', gzipSync(JSON.stringify({ en, ja, boxes, history, counts, release })))
}
