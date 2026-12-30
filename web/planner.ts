import type { Product, Book } from './model.ts'
import { quote } from './model.ts'
import guide from '../public/feed/guide.json' with { type: 'json' }

export type Grade = {nine:number; ten:number; total:number; gems:number; date:string;url:string;provider?:string;popDate?:string;nineDate?:string;tenDate?:string;nineSales?:number;tenSales?:number}
export const grades:Record<string,Grade> = guide.grades
export const formats:Record<string,{packs:number;retail:number}>=guide.packs
export const rates:Record<string,number[]> = guide.rates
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
export function plan(all:Product[],book:Book,sid:string,retail:boolean,custom?:{price:number;packs:number}) {
  const owned=new Set(book.lots.filter(l=>l.count>0).map(l=>l.product))
  const cards=all.filter(p=>p.type!=='sealed')
  const need=cards.filter(p=>!owned.has(p.id)).sort((a,b)=>(quote(b)??0)-(quote(a)??0))
  const sum=(list:Product[])=>list.reduce((n,p)=>n+(quote(p)??0),0)
  const singles=sum(need)
  const r=rates[sid]
  const slots:Record<string,number>={}
  if(r){
    const names=['Double Rare','Ultra Rare','Illustration Rare','Special Illustration Rare','Hyper Rare']
    r.forEach((n,i)=>{if(n) slots[names[i]]=1/n})
    slots['Mega Hyper Rare']=slots['Hyper Rare']
    slots.Common=4
    slots.Uncommon=3
    slots.Rare=1-slots['Double Rare']-slots['Ultra Rare']
  }
  // Separate numbered variants can share a rarity with ordinary cards. Their
  // reverse slot odds are unknown, so keep them in singles but out of the draw.
  const eligible=cards.filter(c=>!c.name.includes(' Ball Pattern)') && c.variants[0]?.[0]!=='reverseHolofoil')
  const rows=Object.entries(slots).flatMap(([rarity,weight])=>{
    const group=eligible.filter(c=>c.rarity===rarity)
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
  let best={name:'Singles only',total:singles,packs:0,qty:0,newCards:0,remaining:singles}
  const options:Offer[]=[]
  function offer(id:number,name:string,price:number,packs:number){
    if(!r||price<=0||!Number.isSafeInteger(packs)||packs<1||packs>144)return
    const hit=expected(packs)
    options.push({id,name,price,packs,...hit,ev:Math.round(ev*packs),returnRate:ev*packs/price,total:price+singles-hit.avoided})
    for(let qty=1;qty*packs<=144;qty++){
      const {newCards,avoided}=expected(qty*packs)
      const remaining=singles-avoided,total=price*qty+remaining
      if(total<best.total) best={qty,name,total,remaining,newCards,packs:qty*packs}
    }
  }
  for(const p of all){
    const f=formats[p.id]
    if(f && p.type==='sealed')offer(p.id,p.name,retail&&!printStatus(sid)?f.retail:quote(p)??0,f.packs)
  }
  if(custom)offer(0,'Your offer',custom.price,custom.packs)
  options.sort((a,b)=>b.returnRate-a.returnRate)
  return {options,ev:Math.round(ev),singles,need,rows,best,total:cards.length,unpriced:need.filter(p=>!quote(p)).length,excluded:cards.length-eligible.filter(p=>slots[p.rarity]).length}
}
