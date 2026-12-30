import { readFile, readdir, writeFile, mkdir } from 'node:fs/promises'
import { gzipSync, gunzipSync } from 'node:zlib'
import { setTimeout as sleep } from 'node:timers/promises'
import { update } from './provider.mjs'

const base = 'https://comps-studio.keenwave262144.chatgpt.site'
const key = process.env.STUDIO_PUBLISH_KEY
const local = process.argv.includes('--dry-run')
const release = local ? '1-1' : process.env.GITHUB_RUN_ID + '-' + process.env.GITHUB_RUN_ATTEMPT
if (!local && ((!key && !process.argv.includes('--pages-only')) || !/^\d+-\d+$/.test(release)))
  throw Error('Use the trusted release workflow or --dry-run')
async function api(path, body, attempts = 4) {
  for (let n = 1; n <= attempts; n++) {
    const req = {
      method: body ? 'POST' : 'GET',
      signal: AbortSignal.timeout(50000),
      redirect: 'error',
      headers: { 'X-Studio-Key': key, 'Content-Type': 'application/octet-stream' },
      body,
    }
    try {
      const response = await fetch(base + '/_studio/' + path, req)
      if (!response.ok)
        throw Error(path + ' HTTP ' + response.status + ' ' + (await response.text()).slice(0, 150))
      return Buffer.from(await response.arrayBuffer())
    } catch (e) {
      if (n === attempts) throw e
      await sleep(n * 1500)
    }
  }
}
const fromSeed = async (name) => JSON.parse(await readFile('public/feed/' + name + '.json'))
const backup = process.argv.includes('--pages-only')
const active = local || backup ? {} : JSON.parse(await api('active'))
let state
if (backup) {
  const prior = await fetch('https://nicdeleon00.github.io/comps-studio/feed/market.gz', {
    signal: AbortSignal.timeout(60000), redirect: 'error',
  })
  if (!prior.ok) throw Error('No verified GitHub baseline')
  state = JSON.parse(gunzipSync(Buffer.from(await prior.arrayBuffer())))
  active.release = state.release
  if (!active.release || !state.history) throw Error('Invalid GitHub baseline')
} else if (active.release) {
  const chunks = []
  for (let i = 0; i < active.parts; i++) chunks.push(await api('state?file=state/' + i))
  state = JSON.parse(gunzipSync(Buffer.concat(chunks)))
  if (state.release !== active.release) throw Error('Unexpected market snapshot')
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
if (!local && !backup) {
  state.release = release
  const snapshot = gzipSync(JSON.stringify(state))
  const files = []
  const add = async (dir) => {
    for (const f of await readdir(root + '/' + dir, { withFileTypes: true })) {
      if (f.isDirectory()) await add(dir + f.name + '/')
      else files.push([dir + f.name, null])
    }
  }
  await add('')
  let parts = 0
  for (let start = 0; start < snapshot.length; start += 3000000)
    files.push(['state/' + parts++, snapshot.subarray(start, start + 3000000)])
  const count = files.length
  console.log('Staging', count, 'objects')
  await Promise.all(
    Array.from({ length: 7 }, async () => {
      while (files.length) {
        const [path, buffer] = files.shift()
        const payload = buffer || (await readFile(root + '/' + path))
        const result = JSON.parse(
          await api('stage?release=' + release + '&file=' + encodeURIComponent(path), payload),
        )
        if (result.bytes !== payload.length) throw Error('Incomplete file ' + path)
      }
    }),
  )
  let published
  try {
    published = JSON.parse(
      await api(
        'commit?release=' + release,
        JSON.stringify({ parts, files: count, parent: active.release || '' }),
        1,
      ),
    )
  } catch (err) {
    published = JSON.parse(await api('active'))
    if (published.release !== release) throw err
  }
  try {
    const read = async (path) => {
      const res = await fetch(base + '/' + path + '?release=' + release, {
        signal: AbortSignal.timeout(20000),
      })
      if (!res.ok) throw Error('Readback failed: ' + path)
      return res
    }
    const status = await (await read('feed/status.json')).json()
    if (status.release !== release || !status.ok) throw Error('Market readback failed')
    const html = await (await read('index.html')).text()
    const assets = [...html.matchAll(/(?:src|href)="\.\/(assets\/[\w.-]+)"/g)].map((m) => m[1])
    if (!assets.some((a) => a.endsWith('.js')) || !assets.some((a) => a.endsWith('.css')))
      throw Error('Incomplete page')
    for (const path of assets)
      if (!Buffer.from(await (await read(path)).arrayBuffer()).equals(await readFile(root + '/' + path)))
        throw Error('Asset mismatch')
  } catch (error) {
    if (published.previous) await api('rollback?release=' + release, '{}')
    throw error
  }
  console.log('Verified', base, release)
  if (published.retired)
    await api('clean?release=' + published.retired, '{}').catch((e) => console.warn(e.message))
}
