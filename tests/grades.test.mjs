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
