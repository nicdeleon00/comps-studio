import { observe, restocks } from '../hosting/index.js'
import { credentials, deliver } from './notify.mjs'
import { setTimeout as wait } from 'node:timers/promises'
const stores = [
  [4483, '1000 Sycamore School Rd', '76134', 32.635971, -97.334516],
  [1379, '5721 Crowley Road', '76134', 32.663081, -97.347453],
  [12479, '1100 E Seminary Dr', '76115', 32.684011, -97.314519],
  [4009, '5264 Trail Lake Dr, Ste B', '76133', 32.670015, -97.382782],
  [4295, '6267 Granbury Rd', '76133', 32.6583, -97.4006],
  [17681, '4433 Mansfield Hwy', '76119', 32.6739, -97.2587],
  [10027, '5700 Rendon Bloodworth Rd', '76140', 32.577805, -97.23971],
]
const products = {
  196214126503: 'Sleeved booster',
  820650853319: 'Checklane booster',
  820650809859: '3-booster tin',
  196214134515: 'Booster tin',
  196214156999: 'Poké Ball tin',
  728192507076: '10 cards · repack',
  728192558375: '15-card pack',
  728192507083: 'Evolutions mini packs',
}
export { observe }
const origin = 'https://comps-studio.keenwave262144.chatgpt.site'
async function poll() {
  const key = process.env.STUDIO_PUBLISH_KEY
  const response = await fetch(origin + '/feed/stock.json', {
    headers: key ? { 'X-Studio-Key': key } : {},
    redirect: 'error',
    signal: AbortSignal.timeout(15000),
  })
  if (!response.ok) throw Error('History unavailable')
  const prev = await response.json()
  if (
    process.argv.includes('--publish') &&
    prev.stores.some((store) => store.items.some((item) => item.state && !item.state.samples))
  )
    throw Error('History incomplete')
  const data = { at: Date.now(), stores: [] }
  let valid = 0
  for (const [id, address, zip, lat, lon] of stores) {
    const items = []
    const store = prev.stores.find((s) => s.id === id)
    for (const [upc, name] of Object.entries(products)) {
      const old = store?.items.find((item) => item.upc === upc)
      let state = old?.state
      try {
        const r = await fetch(
          'https://www.dollargeneral.com/bin/omni/pickup/product/detail?store=' + id + '&upc=' + upc,
          { signal: AbortSignal.timeout(10000) },
        )
        if (!r.ok) throw Error('DG ' + r.status)
        const p = await r.json()
        if (String(p.upc) !== upc || !/pok.mon/i.test(p.description)) throw Error('Unexpected product')
        state = observe(state, p.availableStockStore, data.at)
        valid++
      } catch (e) {
        console.warn(id, upc, e.message)
      }
      items.push({ upc, name, state })
      await wait(450)
    }
    data.stores.push({ id, address, zip, lat, lon, items })
    console.log(id, items.map((i) => i.state?.count ?? '?').join(' '))
  }
  if (valid < stores.length * Object.keys(products).length * 0.7) throw Error('Insufficient DG coverage')
  data.events = restocks(prev, data)
  data.startedAt = prev.startedAt || prev.at || data.at
  let jwt = null
  try {
    jwt = credentials()
  } catch {
    console.warn('Invalid Apple signing configuration')
  }
  data.pushReady = !!jwt
  if (process.argv.includes('--publish')) {
    if (!key) throw Error('No publisher key')
    const r = await fetch(origin + '/_studio/stock', {
      method: 'POST',
      headers: { 'X-Studio-Key': key, 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
      redirect: 'error',
    })
    if (!r.ok) throw Error('Stock publish ' + r.status)
    await deliver(data, jwt, async (path, body) => {
      const reply = await fetch(origin + '/_studio/' + path, {
        method: body ? 'POST' : 'GET',
        headers: { 'X-Studio-Key': key, 'Content-Type': 'application/json' },
        body: body ? JSON.stringify(body) : undefined,
        redirect: 'error',
        signal: AbortSignal.timeout(15000),
      })
      if (!reply.ok) throw Error('Notification service unavailable')
      return reply.json()
    })
    if (!jwt && process.env.APNS_KEY) throw Error('Check Apple configuration')
  } else {
    const { writeFile } = await import('node:fs/promises')
    await writeFile('.work/stock.json', JSON.stringify(data))
  }
}
if (import.meta.main) {
  if (process.argv.includes('--alerts')) {
    const jwt = credentials()
    if (jwt) {
      const call = async (path, body) => {
        const res = await fetch(origin + '/_studio/' + path, {
          method: body ? 'POST' : 'GET',
          redirect: 'error',
          signal: AbortSignal.timeout(20000),
          headers: { 'X-Studio-Key': process.env.STUDIO_PUBLISH_KEY, 'Content-Type': 'application/json' },
          body: body ? JSON.stringify(body) : undefined,
        })
        if (!res.ok) throw Error('Delivery service unavailable')
        return res.json()
      }
      const response = await call('devices')
      await deliver(response.feed, jwt, (path, body) => (path === 'devices' ? response : call(path, body)))
    }
  } else await poll()
}
