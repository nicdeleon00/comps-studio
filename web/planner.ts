import type { Product, Book } from './model.ts'
import { quote } from './model.ts'
import guide from '../public/feed/guide.json' with { type: 'json' }

export type Grade = {history?:[string,number,number][];nine:number; ten:number; total:number; gems:number; date:string;url:string;provider?:string;popDate?:string;nineDate?:string;tenDate?:string;nineSales?:number;tenSales?:number}
export const grades:Record<string,Grade> = Object.fromEntries(Object.entries(guide.grades).map(([id,row])=>{
  const history='history' in row?row.history.filter((t):t is [string,number,number]=>t.length===3&&typeof t[0]==='string'&&typeof t[1]==='number'&&typeof t[2]==='number'):undefined
  return [id,{...row,history}]
}))
export const formats:Record<string,{packs:number;retail:number}>=guide.packs
export const rates:Record<string,number[]> = guide.rates
// Pullnomics per-set data, Sword & Shield columns are V, VMAX, full art.
const older:Record<string,number[]>={2701:[8,23.5,25],2754:[9,19,32],2807:[0,30,27],2848:[9,16.5,36.5],2906:[11,26.5,26],2948:[7.5,0,19],3040:[7.5,0,50.5],3118:[8.5,0,51],3170:[8.5,0,48],17688:[8,0,0]}
export const japanese=new Set('23598 23600 23602 23603 23604 23605 23606 23607 23608 23609 23610 23611 23612 23613 23614 23615 23777 24173 24260 24310 24399 24400 24459 24600 24653 24711 24791 24956'.split(' '))
Object.assign(rates,older,{23529:[0,30,12,57,118],24587:[0,11,9,80,1400],24655:[4.5,12,9.5,82.5,975],24688:[5,12,10,102.5,1315],24722:[4.5,0,5.5,20.5,0],24831:[5,12.5,10,85,1185]})
for(const id of japanese)rates[id]=[10]
// Standard ten-card English expansion packs. Basic slots only, no invented hits.
export const basic=new Set('1367 1368 1369 1370 1380 1381 1382 1384 1385 1386 1387 1390 1391 1394 1399 1400 1402 1403 1405 1406 1408 1412 1413 1415 1417 1424 1430 1464 1481 1494 1509 1534 1576 1661 1701 1780 1815 1842 1863 1919 1957 2071 2178 2209 2278 2328 2377 2420 2464 2534 2585 2626 2675 2765'.split(' '))
for(const id of basic)rates[id]=[5,3]
export const vintage=new Set('604 605 630 635 1373 1440 1441'.split(' '))
for(const id of vintage)rates[id]=[3]
rates['23599']=[120]
export const partial=(sid:string)=>vintage.has(sid)||sid==='23599'||basic.has(sid)||sid==='23529'||!!older[sid]||japanese.has(sid)||['24722','24587'].includes(sid)
export function format(p:Product){
  if(/code card|digital code|online code|empty box|jumbo card|accessor|sleeves/i.test(p.name))return
  if(formats[p.id])return formats[p.id]
  if(p.type!=='sealed'||!rates[p.setID])return
  const name=p.name
  if(/case|display|center|set of|costco/i.test(name))return
  const special=['2754','17688'].includes(p.setID)
  if(japanese.has(p.setID)||p.setID==='23599'){
    const count=name.endsWith(' Booster Box')?(p.setID==='23599'?20:30):name.endsWith(' Booster Pack')?1:0
    return count?{packs:count,retail:0}:undefined
  }
  if(p.id===138130&&p.setID==='604')return {packs:1,retail:0}
  if(basic.has(p.setID)&&!/ Booster (Box|Pack)$/.test(name))return
  if(vintage.has(p.setID)&&name.endsWith('Booster Pack [Unlimited Edition]'))return {packs:1,retail:0}
  const count=/ Half Booster Box$/.test(name)?18:/ Booster Pack$/.test(name)?1:/ Booster Box$/.test(name)?36:/ Booster Bundle$/.test(name)?6:/ 3[- ]Pack Blister/.test(name)?3:/ 2[- ]Pack Blister/.test(name)?2:/ Elite Trainer Box( \[.*\])?$/.test(name)&&p.setID!=='24722'?special?10:older[p.setID]?8:9:0
  if(count)return {packs:count,retail:0}
}
export function printStatus(id:string) {
  if(guide.outOfPrint.includes(id))return 'Out of print'
  if(guide.historical.includes(id))return 'Historical MSRP · print status unconfirmed'
  return ''
}
export function grading(raw:number,nine:number,ten:number,gem:number,low:number,risk:number,cost:number,fee:number) {
  if (![raw,nine,ten,gem,low,risk,cost,fee].every(x=>Number.isFinite(x)&&x>=0) || fee>=100 || gem+risk>100 || !raw || !nine || !ten) return
  const net=1-fee/100
  const difference=(sale:number)=>(sale-raw)*net-cost
  const gain=difference((gem*ten+risk*low+(100-gem-risk)*nine)/100)
  const threshold=ten>nine?100*(raw+cost/net-nine+(nine-low)*risk/100)/(ten-nine):null
  return {gain:Math.round(gain)||0,nine:Math.round(difference(nine)),ten:Math.round(difference(ten)),threshold}
}

export type Offer={name:string;id:number;packs:number;price:number;ev:number;newCards:number;avoided:number;returnRate:number;total:number}
export function weights(sid:string){
  const r=rates[sid]
  const slots:Record<string,number>={}
  if(r){
    if(vintage.has(sid)){slots['Holo Rare']=1/3;slots.Rare=2/3}
    else if(sid==='23599')slots['Special Art Rare']=1/120
    else if(basic.has(sid)){slots.Common=5;slots.Uncommon=3}
    else if(japanese.has(sid))slots['Art Rare']=.1
    else {
      const names=older[sid]?['Pokémon V','VMAX','Full art']:['Double Rare','Ultra Rare','Illustration Rare','Special Illustration Rare','Hyper Rare']
      r.forEach((n,i)=>{if(n)slots[names[i]]=1/n})
      if(!older[sid]&&sid!=='24722'){
        slots['Mega Hyper Rare']=slots['Hyper Rare']
        slots.Common=4
        slots.Uncommon=3
        if(r[0]&&r[1])slots.Rare=1-slots['Double Rare']-slots['Ultra Rare']
      }
    }
  }
  return slots
}
export function plan(all:Product[],book:Book,sid:string,retail:boolean,custom?:{price:number;packs:number}) {
  const owned=new Set(book.lots.filter(l=>l.count>0).map(l=>l.product))
  const cards=all.filter(p=>p.type!=='sealed')
  const need=cards.filter(p=>!owned.has(p.id)).sort((a,b)=>(quote(b)??0)-(quote(a)??0))
  const sum=(list:Product[])=>list.reduce((n,p)=>n+(quote(p)??0),0)
  const singles=sum(need)
  const r=rates[sid],slots=weights(sid)
  function tier(c:Product){
    if(!older[sid])return c.rarity
    if(c.rarity!=='Ultra Rare')return ''
    return /\(Full Art\)$/.test(c.name)?'Full art':/ VMAX$/.test(c.name)?'VMAX':/ V$/.test(c.name)?'Pokémon V':''
  }
  // Separate numbered variants can share a rarity with ordinary cards. Their
  // reverse slot odds are unknown, so keep them in singles but out of the draw.
  const eligible=cards.filter(c=>!c.name.includes(' Ball Pattern)') && c.variants[0]?.[0]!=='reverseHolofoil')
  const rows=Object.entries(slots).flatMap(([rarity,weight])=>{
    const group=eligible.filter(c=>tier(c)===rarity)
    if(!weight||!group.length)return []
    const missing=group.filter(c=>!owned.has(c.id))
    const chance=Math.min(1,weight/group.length)
    return [{rarity,chance,weight,ev:sum(group)*chance,left:sum(missing),missing:missing.length}]
  })
  const ev=rows.reduce((n,g)=>n+g.ev,0)
  function expected(packs:number){
    let newCards=0, avoided=0
    for(const group of rows){
      const found=1-(1-group.chance)**packs
      newCards+=group.missing*found
      avoided+=group.left*found
    }
    return {newCards,avoided:Math.round(avoided)}
  }
  let best={mix:[] as {item:Offer;qty:number}[],name:'Singles only',total:singles,packs:0,qty:0,newCards:0,remaining:singles}
  const options:Offer[]=[]
  function offer(id:number,name:string,price:number,packs:number){
    if(!r||price<=0||!Number.isSafeInteger(packs)||packs<1||packs>144)return
    const hit=expected(packs)
    options.push({id,name,price,packs,...hit,ev:Math.round(ev*packs),returnRate:ev*packs/price,total:price+singles-hit.avoided})
  }
  for(const p of all){
    const f=format(p)
    if(f && p.type==='sealed')offer(p.id,p.name,retail&&!printStatus(sid)?f.retail:quote(p)??0,f.packs)
  }
  if(custom)offer(0,'Your offer',custom.price,custom.packs)
  // Minimum cost for every reachable pack count.
  const cost=Array<number>(145).fill(Infinity),last:Offer[]=[]
  cost[0]=0
  for(let n=1;n<=144;n++){
    for(const item of options){
      const candidate=cost[n-item.packs]+item.price
      if(candidate<cost[n]){cost[n]=candidate;last[n]=item}
    }
    if(!Number.isFinite(cost[n]))continue
    const {newCards,avoided}=expected(n)
    const remaining=singles-avoided,total=remaining+cost[n]
    if(total>=best.total)continue
    const counts=new Map<Offer,number>()
    for(let k=n;k>0;k-=last[k].packs)counts.set(last[k],(counts.get(last[k])||0)+1)
    const mix=[...counts].map(([item,qty])=>({item,qty})).sort((a,b)=>a.item.price/a.item.packs-b.item.price/b.item.packs)
    best={mix,name:mix[0].item.name,qty:mix[0].qty,total,packs:n,newCards,remaining}
  }
  options.sort((a,b)=>b.returnRate-a.returnRate)
  return {options,ev:Math.round(ev),singles,need,rows,best,total:cards.length,unpriced:need.filter(p=>!quote(p)).length,excluded:cards.length-eligible.filter(p=>slots[tier(p)]).length}
}
