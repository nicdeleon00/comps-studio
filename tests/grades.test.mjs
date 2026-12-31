import assert from 'node:assert/strict'
import {test} from 'node:test'
import {verified,queue} from '../tools/graded.mjs'
import {grades,printStatus} from '../web/planner.ts'
const day='2026-12-29'
const prices={tcgplayer_id:'123',currency:'USD',pokeinvest_id:'pi_105',
  page_url:'https://www.pokeinvest.io/card/demo/123',
  population:{psa_10:4,psa_total:12,psa_last_updated:day},
  graded:[9,10].map(n=>({grader:'PSA',grade:String(n),basis:'median',sales:5,median_usd:n*20,newest_sale:{date:day}}))}
test('Only paired PSA medians with matched ID and valid gem counts are published',()=>{
 const parse=v=>verified({id:123},{...prices,...v},day)
 assert.equal(parse({}).ten,200)
 assert.equal(parse({}).nine,180)
 for(const v of [{tcgplayer_id:'1'},{currency:'EUR'},{population:{psa_total:0}},{graded:prices.graded.slice(1)},{graded:prices.graded.map(x=>({...x,sales:1}))},{graded:prices.graded.map(x=>({...x,grader:'BGS'}))}])assert.equal(parse(v),undefined)
 assert(Object.values(grades).length>=167)
 assert.equal(printStatus('604'),'Out of print')
 assert.match(printStatus('23237'),/unconfirmed/)
})
test('Rotation honors budget and avoids same-day repeats',()=>{
 const c={sets:{a:['Set']},cards:Array.from({length:400},(_,i)=>[i+1,'Card','a',String(i+1),null,'Rare',[['normal',1]]])}
 const guide={grades:{},checked:{1:day,2:'2026-12-01'}}
 const pool=queue([[c,'en']],guide,day,285)
 assert.equal(pool.length,285)
 assert(pool.every(v=>v.id>2))
})

import {pairedHistory,mergeHistory} from '../tools/graded.mjs'
test('Weekly charts keep only matching cards and weeks with two supported PSA medians',()=>{
 const point={basis:'median',price_usd:21,sales:4,date:'2026-12-07'}
 const row={pi:'pi_1',date:'2026-12-30',nine:22,ten:44}
 const data={currency:'USD',tcgplayer_id:123,pokeinvest_id:row.pi,grades:{'PSA 9':[point],'PSA 10':[{...point,price_usd:42}]}}
 assert.deepEqual(pairedHistory(124,row,data),[])
 assert.deepEqual(mergeHistory(row,pairedHistory(123,row,data)),[['2026-12-07',21,42],['2026-12-30',22,44]])
 data.grades['PSA 10'][0].basis='last'
 assert.deepEqual(pairedHistory(123,row,data),[])
})

test('Backfill coverage has only sorted distinct weekly pairs and a current observation',()=>{
 const covered=Object.values(grades).filter(g=>g.history?.length>1)
 assert(covered.length>=17)
 for(const g of covered){
   assert.deepEqual(g.history.at(-1),[g.date,g.nine,g.ten])
   assert(g.history.every(([d,a,b],i)=>a>0&&b>0&&(i===0||g.history[i-1][0]<d)))
 }
})

import {mapSets,matchCard,references,setRates} from '../tools/reference.mjs'
import guide from '../public/feed/guide.json' with {type:'json'}
test('CARDZ requires matching language, unique variant, set and number and preserves dates',()=>{
 const row=[23,'Eevee (Full Art)','12','017','100','Rare',[['holofoil',10]]]
 const en={sets:{12:['Example Set','EXM'],13:['Another','OTH']},cards:[row]}
 const ref={id:'c3456789ab',franchise:'pokemon',cardLanguage:'en',setName:{en:'Example Set'},printingIdentity:{setCode:'EXM'},collectorNumber:'17/100',image:{alt:'Eevee'},pricePsa10:{value:50,status:'ready',asOf:day},populationPsa10:{value:2,status:'ready',asOf:day}}
 const tables={en:mapSets(en),ja:mapSets({sets:{},cards:[]})}
 assert.equal(matchCard(ref,tables),23)
 for(const bad of [{cardLanguage:'ja'},{printingIdentity:{setCode:'OTH'}},{collectorNumber:'17/101'},{variantLabel:'Master Ball'},{officialName:'Eevee Reverse Holo'},{image:{alt:'Flareon'}}])assert.equal(matchCard({...ref,...bad},tables),undefined)
 assert.deepEqual(references([ref,{...ref,id:'c987654321'}],tables),{})
 assert.deepEqual(references([ref],tables)[23],{id:ref.id,ten:50,date:day,count:2,popDate:day})
 assert.equal(matchCard(ref,{en:mapSets({...en,cards:[row,row]})}),undefined)
 assert.deepEqual(setRates('header\nExample Set,2023,22,500,50,10',tables.en,day)[12],{total:500,gems:50,tracked:22,date:day})
 assert.deepEqual(setRates('header\nExample Set,2023,22,500,50,50',tables.en,day),{})
})
test('The offline guide keeps graded prices, full pairs and set benchmarks separate',()=>{
 assert(Object.keys(guide.references).length>=2600)
 assert(Object.keys(guide.setRates).length>=130)
 assert(Object.keys(guide.grades).length>=420)
 assert(Object.values(guide.grades).filter(x=>x.history?.length>1).length>=100)
 assert(Object.values(guide.references).every(r=>r.ten>0&&r.count>0&&!r.nine&&!r.total))
 assert.equal(guide.references[517045].id,'c40cf02c7783852e4')
})
