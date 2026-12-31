import {readFile,writeFile} from 'node:fs/promises'
import {setTimeout as wait} from 'node:timers/promises'
import {pathToFileURL} from 'node:url'
const root='https://nicdeleon00.github.io/comps-studio/feed/'
const read=async n=>JSON.parse(await readFile(n,'utf8'))
const date=s=>typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(Date.parse(s))&&Date.parse(s)<Date.now()+86400000
export function verified(card,data,day){
  if(!data || String(card.id)!==String(data.tcgplayer_id) || !/^pi_\d+$/.test(data.pokeinvest_id) ||
     !/^https:\/\/www\.pokeinvest\.io\/card\//.test(data.page_url)||data.currency!=='USD')return
  const p=data.population
  if(!p || !Number.isSafeInteger(p.psa_10)||!Number.isSafeInteger(p.psa_total)||p.psa_10<0||p.psa_total<=0||p.psa_10>p.psa_total||!date(p.psa_last_updated))return
  const sale=n=>data.graded?.find(s=>s.grader==='PSA'&&String(s.grade)===n&&s.basis==='median'&&s.sales>=3&&
    Number.isFinite(s.median_usd)&&s.median_usd>0&&s.median_usd<1e7&&date(s.newest_sale?.date))
  const a=sale('9'),b=sale('10')
  if(!a||!b)return
  return {nine:a.median_usd,ten:b.median_usd,gems:p.psa_10,total:p.psa_total,
    date:day,url:data.page_url,provider:'PokeInvest',pi:data.pokeinvest_id,
    popDate:p.psa_last_updated,nineDate:a.newest_sale.date,tenDate:b.newest_sale.date,
    nineSales:a.sales,tenSales:b.sales}
}
export function queue(catalog,guide,day,limit){
  const cards=[]
  for(const [index,lang] of catalog){
    for(const [id,name,sid,no,,rarity,variants] of index.cards){
      const group=index.sets[sid], price=variants[0]?.[1]
      if(!no||!group||price<=0||!Number.isFinite(price))continue
      const checked=guide.checked?.[id], prior=guide.grades[id]
      const age=checked?(Date.parse(day)-Date.parse(checked))/86400000:Infinity
      if(age<1)continue
      const rank=Math.log2(Math.min(300,price))+(/illustration|secret|special art/i.test(rarity)?1:0)+
        (/Charizard|Pikachu|Umbreon|Gengar|Rayquaza/i.test(name)?0.7:0)+(group[3]>='2020'?1:0)
      const title=name.split(' - ')[0].replace(/\s*\(.*$/,'')
      const set=group[0].replace(/^(SV\d+: |SWSH\d+: )/,'')
      cards.push({id,rank,age,prior,lang,q:prior?.pi||[title,no,lang==='ja'?'Japanese':'',set].filter(Boolean).join(' ')})
    }
  }
  // Prioritize cards with verified PSA 10 activity for the missing PSA 9 and population.
  for(const card of cards){
    const ref=guide.references?.[card.id]
    if(ref&&!card.prior)card.rank+=4+Math.log10(1+ref.count)
  }
  const sorted=cards.sort((a,b)=>b.rank-a.rank||a.id-b.id)
  const fresh=sorted.filter(c=>!isFinite(c.age)&&!c.prior)
  const due=sorted.filter(c=>c.prior&&c.age>=7).sort((a,b)=>b.age-a.age)
  const retry=sorted.filter(c=>!c.prior&&Number.isFinite(c.age)&&c.age>=60)
  return [...new Set([...due.slice(0,Math.floor(limit*.25)),...fresh.filter(c=>c.lang==='ja').slice(0,Math.floor(limit*.05)),...fresh,...due,...retry])].slice(0,limit)
}
export function pairedHistory(id,row,data){
  if(!row.pi||!data||row.pi!==data.pokeinvest_id||String(id)!==String(data.tcgplayer_id)||data.currency!=='USD')return []
  const extract=label=>new Map((data.grades?.[label]||[]).filter(p=>date(p.date)&&p.basis==='median'&&p.sales>=3&&Number.isFinite(p.price_usd)&&p.price_usd>0&&p.price_usd<1e7).map(p=>[p.date,p.price_usd]))
  const nine=extract('PSA 9'),ten=extract('PSA 10')
  return [...nine].filter(([day])=>ten.has(day)&&day<row.date).map(([day,v])=>[day,v,ten.get(day)]).sort((a,b)=>a[0].localeCompare(b[0])).slice(-260)
}
export function mergeHistory(row,additions=[]){
  const points=new Map([...additions,...(row.history||[]),[row.date,row.nine,row.ten]].map(p=>[p[0],p]))
  return [...points.values()].sort((a,b)=>a[0].localeCompare(b[0])).slice(-365)
}
export async function fillHistory(guide,limit,day){
  const batch=Object.entries(guide.grades).filter(([,row])=>row.pi&&!row.backfilled&&(!row.tried||Date.parse(day)-Date.parse(row.tried)>30*86400000))
    .sort(([,a],[,b])=>b.ten-a.ten).slice(0,limit)
  let calls=0,filled=0,errors=0
  for(const [id,row] of batch){
    calls++
    try{
      const res=await fetch('https://www.pokeinvest.io/mcp',{method:'POST',redirect:'error',signal:AbortSignal.timeout(15000),
        headers:{'content-type':'application/json',accept:'application/json, text/event-stream'},
        body:JSON.stringify({jsonrpc:'2.0',id:calls,method:'tools/call',params:{name:'get_price_history',arguments:{card:row.pi}}})})
      if([401,403,429].includes(res.status))break
      const data=(await res.json()).result?.structuredContent
      if(!data?.grades)throw Error('Unavailable')
      const points=pairedHistory(id,row,data)
      row.tried=day
      if(points.length){row.history=mergeHistory(row,points);row.backfilled=day;filled++}
    }catch{if(++errors>=3)break}
    await wait(600)
  }
  return {calls,filled,errors}
}
async function run(){
  const seed=process.argv.includes('--seed')
  const dir=seed?'public/feed/':'dist/feed/'
  const guide=await read(seed&&process.argv.includes('--expand')?'.work/expanded.json':'public/feed/guide.json')
  const day=new Date().toISOString().slice(0,10)
  if(!seed){
    const res=await fetch(root+'guide.json?refresh='+Date.now(),{redirect:'error',signal:AbortSignal.timeout(20000)})
    if(!res.ok)throw Error('Cannot carry forward verified PSA history')
    const previous=await res.json()
    if(!previous.grades||Object.keys(previous.grades).length<13)throw Error('Invalid PSA baseline')
    for(const [key,row] of Object.entries(previous.grades)){
      const bundled=guide.grades[key]
      if(!bundled||row.date>=bundled.date){
        if(bundled?.backfilled&&!row.backfilled&&row.pi===bundled.pi){
          row.history=mergeHistory(row,bundled.history)
          row.backfilled=bundled.backfilled
        }
        guide.grades[key]=row
      }
    }
    for(const key of ['references','setRates']){
      guide[key]={...guide[key]}
      for(const [id,row] of Object.entries(previous[key]||{})){
        if(!guide[key][id]||row.date>=guide[key][id].date)guide[key][id]=row
      }
    }
    for(const key of ['referenceDate','rateDate'])if(previous[key]>=(guide[key]||''))guide[key]=previous[key]
    guide.checked={...guide.checked,...previous.checked}
    if(previous.sync?.day>=(guide.sync?.day||''))guide.sync=previous.sync
  }
  const output=seed?'.work/newguide.json':dir+'guide.json'
  if(!seed && (process.env.GITHUB_EVENT_NAME!=='schedule'||guide.sync?.day===day)){
    await writeFile(output,JSON.stringify(guide))
    console.log('Carried forward',Object.keys(guide.grades).length,'grading summaries')
    return
  }
  guide.checked??={}
  const pool=queue([[await read(dir+'index.json'),'en'],[await read(dir+'index-ja.json'),'ja']],guide,day,220)
  let calls=0,accepted=0,errors=0,missed=0
  for(const card of pool){
    calls++
    try{
      const r=await fetch('https://www.pokeinvest.io/mcp',{method:'POST',redirect:'error',
        headers:{'content-type':'application/json',accept:'application/json, text/event-stream'},
        signal:AbortSignal.timeout(10000),
        body:JSON.stringify({jsonrpc:'2.0',id:calls,method:'tools/call',params:{name:'get_card_prices',arguments:{card:card.q}}})})
      if([401,403,429].includes(r.status)){console.warn('Provider limit',r.status);errors++;break}
      if(!r.ok)throw Error('Provider unavailable')
      const packet=await r.json()
      if(/quota|rate limit|too many|limit reached/i.test(JSON.stringify(packet.error||packet.result?.structuredContent?.error||''))){errors++;break}
      if(!packet.result)throw Error('Missing result')
      const row=verified(card,packet.result.structuredContent,day)
      guide.checked[card.id]=day
      if(row){
        const prior=guide.grades[card.id]
        const history=prior?.history|| (prior?.provider?[[prior.date,prior.nine,prior.ten]]:[])
        row.history=[...history.filter(([d])=>d<day),[day,row.nine,row.ten]].slice(-365)
        if(prior?.pi===row.pi){
          if(prior.backfilled)row.backfilled=prior.backfilled
          if(prior.tried)row.tried=prior.tried
        }
        guide.grades[card.id]=row
        accepted++
      }else missed++
    }catch{if(++errors>=5)break}
    if(calls%20===0){
      console.log({calls,accepted,missed,errors})
      if(seed)await writeFile(output,JSON.stringify(guide,null,2))
    }
    await wait(550)
  }
  const weekly=accepted?await fillHistory(guide,seed?20:65,day):null
  guide.sync={day,calls,accepted,missed,errors,weekly,lastSuccess:accepted?day:guide.sync?.lastSuccess||null}
  await writeFile(output,JSON.stringify(guide,null,seed?2:0))
  console.log(guide.sync,'Coverage',Object.keys(guide.grades).length)
  if(!accepted)console.warn('::warning::No new paired PSA quotes. Kept previous coverage.')
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)await run()
