// CC BY 4.0. Adapt the ranked PSA 10 references and set aggregates to Comps product IDs.
// https://price.cardz.game/data and https://pokemonintel.ai/data/
import {readFile,writeFile} from 'node:fs/promises'
import {setTimeout as wait} from 'node:timers/promises'
import {pathToFileURL} from 'node:url'
const json=async path=>JSON.parse(await readFile(path,'utf8'))
const key=s=>String(s??'').toLowerCase().normalize('NFD').replace(/[^a-z0-9]/g,'')
const setKey=s=>key(s?.replace(/^(?:SV|SWSH|ME|SM|XY)\d*:\s+/i,''))
const number=s=>key(s).replace(/^([a-z]*)0+(\d)/,'$1$2')
const day=s=>typeof s==='string'&&/^\d{4}-\d\d-\d\d/.test(s)&&Date.parse(s)<=Date.now()+86400000?s.slice(0,10):undefined
const ready=q=>q?.status==='ready'&&Number.isFinite(q.value)&&q.value>0&&q.value<1e7
function unique(map,k,item){
  if(k)map.set(k,map.has(k)?null:item)
}
export function mapSets(index){
  const names=new Map(),codes=new Map(),rows=new Map()
  for(const [sid,[name,code]] of Object.entries(index.sets)){
    unique(names,setKey(name),sid)
    unique(codes,key(code),sid)
  }
  for(const c of index.cards){
    const k=c[2]+'-'+number(c[3])
    if(!rows.has(k))rows.set(k,[])
    rows.get(k).push(c)
  }
  return {names,codes,rows}
}
export function matchCard(card,tables){
  if(card.franchise!=='pokemon'||!['en','ja'].includes(card.cardLanguage)||!/^c[a-z0-9]{8,40}$/.test(card.id))return
  const {names,codes,rows}=tables[card.cardLanguage]
  const set=names.get(setKey(card.setName?.en)),code=codes.get(key(card.printingIdentity?.setCode))
  if(set&&code&&set!==code)return
  const sid=set||code
  if(!sid||!card.collectorNumber||!card.image?.alt)return
  const [no,total]=card.collectorNumber.split('/')
  const detail=[card.variantLabel,card.officialName,card.printingIdentity?.parallelCode,card.printingIdentity?.finishCode].join(' ')
  if(card.printingIdentity?.editionCode||/1st ed|first ed|shadowless|reverse|stamped|master.?ball|poke.?ball|non.?holo|prerelease|staff|jumbo|error|misprint|signed|world champion/i.test(detail))return
  const found=(rows.get(sid+'-'+number(no))||[]).filter(c=>{
    if(total&&c[4]&&number(total)!==number(c[4]))return false
    const name=key(c[1].replace(/\s*\((?:(?:alternate |special |illustration |secret |full )*art(?: secret)?|secret|illustration rare|special illustration rare|hyper rare|rainbow rare|gold)\)$/i,''))
    return name===key(card.image.alt)&&!c[1].includes('Ball Pattern')&&c[6][0]?.[0]!=='reverseHolofoil'
  })
  return found.length===1?found[0][0]:undefined
}
export function references(cards,tables){
  const byId=new Map()
  for(const card of cards){
    const id=matchCard(card,tables)
    const price=card.pricePsa10,pop=card.populationPsa10
    if(!id||!ready(price)||!day(price.asOf)||!ready(pop)||!Number.isSafeInteger(pop.value)||!day(pop.asOf))continue
    const prior=byId.get(id)
    if(prior?.id===card.id)continue
    unique(byId,id,{id:card.id,ten:Math.round(price.value*100)/100,date:day(price.asOf),count:pop.value,popDate:day(pop.asOf)})
  }
  return Object.fromEntries([...byId].filter(([,row])=>row))
}
export function setRates(csv,table,checked){
  const out=new Map()
  for(const line of csv.trim().split(/\r?\n/).slice(1)){
    const m=line.match(/^(.+),(\d{4})?,(\d+),(\d+),(\d+),([\d.]+)$/)
    if(!m)continue
    const [,name,,tracked,total,gems,pct]=m
    const id=table.names.get(setKey(name))
    if(!id||+total<1||+tracked<1||+gems>+total||Math.abs(100*gems/total-pct)>.011)continue
    unique(out,id,{total:+total,gems:+gems,tracked:+tracked,date:checked})
  }
  return Object.fromEntries([...out].filter(([,row])=>row))
}
export async function refresh(dir,guide,local=false){
  const tables={en:mapSets(await json(dir+'index.json')),ja:mapSets(await json(dir+'index-ja.json'))}
  const today=new Date().toISOString().slice(0,10)
  const request=async url=>{
    const r=await fetch(url,{signal:AbortSignal.timeout(25000),redirect:'error'})
    if(!r.ok)throw Error('Reference service HTTP '+r.status)
    return r
  }
  if(guide.referenceDate!==today||local){
    const cards=[]
    try{
      // Only the first ten pages of the ranked Pokémon index, once per day.
      for(let i=1;i<=10;i++){
        if(!local&&i>1)await wait(6500)
        const page=local?await json('.work/top'+i+'.json'):await (await request('https://price.cardz.game/api/v1/market?scope=pokemon&mode=psa10&page='+i+'&pageSize=500')).json()
        if(!day(page.effectiveAt)||Date.parse(page.effectiveAt)<Date.now()-7*86400000||!Array.isArray(page.cards)||page.cards.length<1)throw Error('Missing current index')
        cards.push(...page.cards)
      }
      const additions=references(cards,tables)
      if(Object.keys(additions).length<500)throw Error('Too few verified matches')
      guide.references??={}
      for(const [id,row] of Object.entries(additions)){
        const prior=guide.references[id]
        if(prior&&prior.id!==row.id)continue
        if(!prior||row.date>=prior.date)guide.references[id]=row
      }
      guide.referenceDate=today
    }catch(e){console.warn('::warning::Keeping last CARDZ prices',e.message)}
  }
  if(guide.rateDate!==today||local){
    try{
      const csv=local?await readFile('.work/intel.csv','utf8'):await (await request('https://pokemonintel.ai/data/psa-gem-rates-by-set.csv')).text()
      const rates=setRates(csv,tables.en,today)
      if(Object.keys(rates).length<80)throw Error('Insufficient coverage')
      guide.setRates={...guide.setRates,...rates}
      guide.rateDate=today
    }catch(e){console.warn('::warning::Keeping set benchmarks',e.message)}
  }
  const refs=Object.keys(guide.references||{})
  console.log('CARDZ reference prices',refs.length,'combined',new Set([...refs,...Object.keys(guide.grades)]).size,'set benchmarks',Object.keys(guide.setRates||{}).length)
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const local=process.argv.includes('--local')
  const dir=local?'public/feed/':'dist/feed/'
  const guide=await json(local?'.work/currentGuide.json':dir+'guide.json')
  await refresh(dir,guide,local)
  if(!local){
    // Resolve only public product IDs. The lookup never needs any collection details.
    const parts=Array.from({length:64},()=>({}))
    for(const lang of ['index','index-ja']){
      const index=await json(dir+lang+'.json')
      for(const [id,name,sid,no] of index.cards){
        if(!no||!index.sets[sid])continue
        const title=name.split(' - ')[0].replace(/\s*\(.*$/,'')
        const set=index.sets[sid][0].replace(/^(SV\d+: |SWSH\d+: )/,'')
        parts[id%64][id]=guide.grades[id]?.pi||[title,no,lang==='index-ja'?'Japanese':'',set].filter(Boolean).join(' ')
      }
    }
    for(const [i,part] of parts.entries())await writeFile(dir+'lookup-'+i+'.json',JSON.stringify(part))
  }
  await writeFile(local?'.work/expanded.json':dir+'guide.json',JSON.stringify(guide))
}
