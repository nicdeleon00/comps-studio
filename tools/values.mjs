// Market only. The database joins holdings privately, after checking every shard.
import {readFile,writeFile} from 'node:fs/promises'
import {catalog,quote} from '../web/model.ts'
import assert from 'node:assert/strict'
const root=process.argv[2]||'dist/feed/'
const read=async key=>JSON.parse(await readFile(root+key+'.json','utf8'))
const {release,updatedAt,products}=await read('status')
const all=catalog(...await Promise.all(['index','index-ja','sealed'].map(read)))
assert.equal(all.size,products)
const chunks=Array.from({length:16},(_,index)=>({release,updatedAt,products,index,items:{}}))
for(const p of all.values()){
 const runs={}
 for(const [variant] of p.variants){
   const prices={}
   for(const condition of p.type==='sealed'?['Sealed']:['NM','LP','MP','HP','DMG']){
     const n=quote(p,{variant,condition})
     if(Number.isSafeInteger(n)&&n>=0)prices[condition]=n
   }
   runs[variant]=prices
 }
 chunks[p.id%16].items[p.id]=runs
}
for(const chunk of chunks){
 const bytes=JSON.stringify(chunk)
 assert(bytes.length<950000)
 await writeFile(root+'values-'+chunk.index+'.json',bytes)
}
console.log('Built 16 condition-price shards for',products,'products')
