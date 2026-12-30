import {test} from 'node:test'
import assert from 'node:assert/strict'
import {grading,plan,format} from '../web/planner.ts'
import {catalog,emptyBook} from '../web/model.ts'
import {readFileSync} from 'node:fs'
const feed = n=>JSON.parse(readFileSync('public/feed/'+n+'.json'))
const set = [...catalog(feed('index'),feed('index-ja'),feed('sealed')).values()].filter(p=>p.setID==='23237')
test('Known grading outcomes, percentage limits and break-even',()=>{
  const a=grading(10000,11000,41000,20,8000,10,3000,10)
  assert.equal(a.gain,3030)
  assert.equal(a.nine,-2100)
  assert.equal(a.ten,24900)
  assert.equal(grading(10000,11000,41000,a.threshold,8000,10,3000,10).gain,0)
  assert.equal(grading(100,100,200,99,0,2,0,1),undefined)
})
test('Singles exclude owned copies, unopened boxes do not count as owned singles',()=>{
  const book=emptyBook()
  const a=plan(set,book,'23237',true)
  const b=plan(set,{...book,lots:[{product:517045,count:4},{product:502000,count:1}]},'23237',true)
  assert.equal(a.need.length,b.need.length+1)
  assert(b.singles<a.singles)
  assert.equal(feed('guide').packs[a.options.find(o=>o.packs===16).id].retail,11999)
  assert.deepEqual(a.options,plan(set,book,'23237',false).options)
  assert.equal(plan(set,book,'23237',true,{price:1,packs:1}).best.name,'Your offer')
  assert.equal(plan(set,book,'no-odds',true).options.length,0)
  const c=plan(set,{...book,lots:set.map(({id})=>({product:id,count:1}))},'23237',false)
  assert.equal(c.best.total,0)
  assert(c.options.every(o=>o.newCards===0))
  const single=plan(set,book,'23237',false,{price:500,packs:1}).options.find(o=>o.id===0)
  assert(a.options.find(o=>o.packs===9).newCards < 9*single.newCards)
})

test('Patterned and reverse-only products never inflate base slots',()=>{
  const base=set.find(p=>p.rarity==='Common')
  const special={...base,id:100,name:'Victini (Master Ball Pattern)',variants:[['holofoil',150]]}
  const reverse={...base,id:101,name:'Victini (Friend Ball)',variants:[['reverseHolofoil',150]]}
  const model=a=>plan(a,emptyBook(),'23237',true)
  const mixed=model([...set,special,reverse])
  assert.equal(mixed.ev,model(set).ev)
  assert.equal(mixed.singles,model(set).singles+30000)
  assert.equal(mixed.excluded,model(set).excluded+2)
})

test('Mixed purchases minimize total expected spend including residual singles',()=>{
  const base=set.find(p=>p.rarity==='Common')
  const cards=Array.from({length:8},(_,i)=>({...base,id:900000+i,variants:[['normal',1]]}))
  const pack={...base,type:'sealed',id:901001,name:'Demo Booster Pack',variants:[['sealed',.45]]}
  const blister={...pack,id:901002,name:'Demo 3-Pack Blister',variants:[['sealed',1.1]]}
  const result=plan([...cards,pack,blister],emptyBook(),'23237',false)
  let optimal=Infinity
  for(let a=0;a<=144;a++)for(let b=0;b*3+a<=144;b++)
    optimal=Math.min(optimal,45*a+110*b+800-Math.round(800*(1-.5**(a+3*b))))
  assert.equal(result.best.total,optimal)
  assert.equal(result.best.mix.length,2)
  assert.equal(result.best.mix.reduce((s,m)=>s+m.item.packs*m.qty,0),result.best.packs)
})

test('Digital codes in the live sealed feed never qualify as boxes or packs',()=>{
  const fake={...set[0],id:900987,setID:'24326',type:'sealed',variants:[['sealed',.01]]}
  assert.equal(format({...fake,name:'Temporal Forces Half Booster Box'}).packs,18)
  for(const name of ['Code Card - White Flare Elite Trainer Box','Code Card - White Flare Booster Pack']){
    assert.equal(plan([{...fake,name}],emptyBook(),'24326',false).options.length,0)
  }
})

test('All modeled sets have resale products, with language-specific pack sizes in both clients',()=>{
  const all=[...catalog(feed('index'),feed('index-ja'),feed('sealed')).values()]
  const guide=feed('guide')
  for(const sid of Object.keys(guide.slots)){
    const model=plan(all.filter(p=>p.setID===sid),emptyBook(),sid,false)
    assert(model.options.length && model.rows.length,sid)
    for(const o of model.options)assert.equal((guide.packs[o.id]??guide.extraPacks[o.id])?.packs,o.packs,o.name)
  }
  for(const [id,code,n] of [[565243,'SV2a',20],[565242,'SV2a',1],[565240,'SV2D',30]]){
    const p=all.find(p=>p.id===id)
    assert.equal(p.code,code)
    assert.equal(format(p).packs,n)
  }
})
