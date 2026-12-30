// USDA FNS public retailer locator. Use numbered DG locations only.
import { writeFile } from 'node:fs/promises'
const api =
  'https://services1.arcgis.com/RLQu0rK7h4kbsBq5/arcgis/rest/services/snap_retailer_location_data/FeatureServer/0/query'
const rows = new Map()
for (let offset = 0; offset < 50000;) {
  const query = new URLSearchParams({
    where: "UPPER(Store_Name) LIKE 'DOLLAR GENERAL%'",
    outFields: 'Store_Name,Store_Street_Address,Zip_Code,Latitude,Longitude',
    orderByFields: 'ObjectId ASC',
    resultRecordCount: '2000',
    resultOffset: String(offset),
    returnGeometry: 'false',
    f: 'json',
  })
  const res = await fetch(api + '?' + query)
  const data = await res.json()
  if (!res.ok || !data.features) throw Error('Retailer lookup failed ' + JSON.stringify(data.error))
  for (const { attributes: a } of data.features) {
    const m = a.Store_Name.match(/^dollar general(?: market| store)?\s*#?\s*0*(\d{1,6})\s*$/i)
    if (!m || !a.Store_Street_Address || !a.Latitude || !a.Longitude) continue
    rows.set(+m[1], [
      +m[1],
      a.Store_Street_Address.trim(),
      String(a.Zip_Code).padStart(5, '0'),
      a.Latitude,
      a.Longitude,
    ])
  }
  offset += data.features.length
  console.log(offset, rows.size)
  if (!data.exceededTransferLimit || !data.features.length) break
}
if (rows.size < 16000 || !rows.has(4483) || !rows.has(1379)) throw Error('Incomplete directory')
const stores = [...rows.values()].sort((a, b) => a[0] - b[0])
await writeFile('hosting/dg-stores.json', JSON.stringify(stores))
await writeFile('public/feed/near.json', JSON.stringify(stores.map(([id,,zip,lat,lon]) => [id,Number(zip),lat,lon])))
