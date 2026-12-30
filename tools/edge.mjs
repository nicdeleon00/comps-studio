import {readFile,writeFile,mkdir} from 'node:fs/promises'
const src=await readFile('hosting/index.js','utf8')
const part=(start,end)=>src.slice(src.indexOf(start),end?src.indexOf(end):undefined)
const edge=[
  await readFile('hosting/webpush.bundle.js','utf8'),
  part('const error =','async function authorized'),
  part('async function subscription','async function manage'),
  part('const hour =','export default'),
  part('const dgSite =','const stockWorker ='),
  part('const webEnc ='),
  await readFile('hosting/edge.js','utf8')
].join('\n')
if(!edge.includes('function observe('))throw Error('Missing filters')
await mkdir('.work',{recursive:true})
await writeFile('.work/inventory.mjs',edge)
