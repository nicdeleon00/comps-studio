import { connect } from 'node:http2'
import { sign } from 'node:crypto'
const hour = 3600000
export function restocks(previous, data) {
  const events = (previous.events || []).filter((e) => data.at - e.at <= 31 * 24 * hour)
  for (const shop of data.stores) {
    const items = shop.items.filter((i) => i.state?.rise?.at === data.at).map((i) => i.upc)
    if (items.length && !events.some((e) => e.at === data.at && e.store === shop.id))
      events.push({ at: data.at, store: shop.id, items })
  }
  return events
}
export function matches(device, data) {
  return data.events.flatMap((e) => {
    if (e.at <= device.since || data.at - e.at > 3 * hour || !device.stores.includes(e.store)) return []
    const shop = data.stores.find((s) => s.id === e.store)
    const items = shop?.items.filter(
      (i) => e.items.includes(i.upc) && i.state?.rise?.at === e.at && data.at - i.state.at < hour,
    )
    return items?.length ? [{ address: shop.address, names: items.map((i) => i.name), at: e.at }] : []
  })
}
export function credentials() {
  const { APNS_KEY_ID: kid, APNS_TEAM_ID: iss, APNS_KEY: key } = process.env
  if (!kid || !iss || !key) return null
  const enc = (obj) => Buffer.from(JSON.stringify(obj)).toString('base64url')
  const input = enc({ alg: 'ES256', kid }) + '.' + enc({ iss, iat: Math.floor(Date.now() / 1000) })
  return (
    input + '.' + sign('sha256', Buffer.from(input), { key, dsaEncoding: 'ieee-p1363' }).toString('base64url')
  )
}
function send(device, events, jwt) {
  const first = events.at(-1)
  const body =
    first.address +
    ' · ' +
    first.names.join(', ') +
    (events.length > 1 ? ' · +' + (events.length - 1) + ' other updates' : '')
  return new Promise((resolve, reject) => {
    const client = connect(
      device.sandbox ? 'https://api.sandbox.push.apple.com' : 'https://api.push.apple.com',
    )
    const fail = () => {
      client.destroy()
      reject(Error('Apple connection failed'))
    }
    client.on('error', fail)
    client.setTimeout(15000, fail)
    const r = client.request({
      ':method': 'POST',
      ':path': '/3/device/' + device.token,
      authorization: 'bearer ' + jwt,
      'apns-topic': 'com.comps.studio',
      'apns-push-type': 'alert',
      'apns-priority': '10',
      'apns-expiration': String(Math.floor((first.at + 3 * hour) / 1000)),
      'apns-collapse-id': 'stock-' + first.at,
    })
    let status
    r.on('error', fail)
    r.on('response', (headers) => {
      status = headers[':status']
    })
    r.on('data', () => {})
    r.on('end', () => {
      client.close()
      resolve(status)
    })
    r.end(
      JSON.stringify({
        aps: {
          alert: { title: 'Dollar General · Likely restock', body },
          sound: 'default',
          'thread-id': 'dg-stock',
        },
      }),
    )
  })
}
export async function deliver(data, jwt, call, transport = send) {
  if (!jwt || !data.events.some((e) => data.at - e.at <= 3 * hour)) return
  const devices = await call('devices')
  const seen = new Set()
  let failures = 0
  for (const device of devices) {
    const events = matches(device, data)
    if (!events.length) continue
    try {
      const status = seen.has(device.token) ? 200 : await transport(device, events, jwt)
      if (status !== 200 && status !== 410) {
        failures++
        continue
      }
      seen.add(device.token)
      await call('receipt', {
        key: device.key,
        revision: device.revision,
        at: data.at,
        expired: status === 410,
      })
    } catch {
      failures++
    }
  }
  if (failures) throw Error('Apple delivery failed for ' + failures + ' devices')
}
