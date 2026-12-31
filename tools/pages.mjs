import { mkdir, readFile, writeFile, copyFile, stat } from 'node:fs/promises'
import assert from 'node:assert/strict'
const studio = 'https://fnjndkycbkfbzosqqswa.supabase.co/functions/v1/inventory'
const pages = 'https://nicdeleon00.github.io/comps-studio'
const report = JSON.parse(await readFile('dist/feed/status.json'))
assert(report.ok && report.release === process.env.GITHUB_RUN_ID + '-' + process.env.GITHUB_RUN_ATTEMPT)
assert((await stat('.pages-market.gz')).size > 100000)
await copyFile('.pages-market.gz', 'dist/feed/market.gz')
const html = (await readFile('dist/index.html','utf8'))
  .replace('<head>', '<head><meta name="referrer" content="no-referrer"><meta http-equiv="Content-Security-Policy" content="default-src \'self\'; img-src \'self\' data: https://tcgplayer-cdn.tcgplayer.com; connect-src \'self\' https://fnjndkycbkfbzosqqswa.supabase.co https://openapi.tcgtracking.com https://price.cardz.game; style-src \'self\' \'unsafe-inline\'; object-src \'none\'; base-uri \'self\'; form-action \'none\'">')
const site=html.replace('<head>','<head><base href="/comps-studio/">')
for(const route of ['','collection','sets','watchlist','trade','stock','lab','product']){
  await mkdir('dist/'+route,{recursive:true})
  await writeFile('dist/'+route+'/index.html',site)
}
async function capture(path,file) {
  for (const url of [studio + path, pages + '/feed/' + file]) {
    try {
      const r = await fetch(url, {signal: AbortSignal.timeout(12000),redirect:'error'})
      if (!r.ok) continue
      const data = await r.json()
      if (!data.shop && !data.stores?.length) continue
      await writeFile('dist/feed/'+file, JSON.stringify(data))
      return data
    } catch {}
  }
  console.warn('No public snapshot available for',file)
}
const stock = await capture('/feed/stock.json','stock.json')
for (const {id} of stock?.stores || []) {
  if (Number.isSafeInteger(id)) await capture('/stock/store?id='+id,'store-'+id+'.json')
}
