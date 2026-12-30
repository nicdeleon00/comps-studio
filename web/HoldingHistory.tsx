import {useEffect,useState} from 'react'
import {grades,type Grade} from './planner.ts'
import {Chart,Segments,useApp} from './ui.tsx'
import {historyFor} from './feed.ts'
import type {Point,Lot} from './model.ts'
import {quote,cents,money,windowed,finish} from './model.ts'
let cache:Promise<Record<string,Grade>>|undefined,version=''
export function usePrices(){
  const {info}=useApp()
  const [rows,set]=useState(grades)
  useEffect(()=>{
    if(!info?.release)return
    if(!cache||version!==info.release){
      version=info.release
      cache=fetch('./feed/guide.json?release='+encodeURIComponent(version)).then(r=>r.json()).then(g=>Object.keys(g.grades).length>=Object.keys(grades).length?g.grades:grades).catch(()=>{cache=undefined;return grades})
    }
    let active=true
    cache.then(g=>{if(active)set(g)})
    return ()=>{active=false}
  },[info?.release])
  return rows
}

export function Comparison({id,raw,data,days}:{id:number;raw?:number|null;data:Point[];days:string}){
  const g=usePrices()[id]
  const [selected,pick]=useState('Raw')
  const mode=g?selected:'Raw'
  const points:Point[]=mode==='Raw'?data:windowed((g.history||[[g.date,g.nine,g.ten]]).map(t=>[t[0],t[mode==='PSA 9'?1:2]] as Point),Number(days))
  return <>
    <div className="comparison">{['Raw','PSA 9','PSA 10'].map((name,i)=>
      <button key={name} disabled={i>0&&!g} aria-pressed={mode===name} onClick={()=>pick(name)}>
        <small>{name}</small><strong>{money(cents(i===0?raw:i===1?g?.nine:g?.ten))}</strong>
      </button>)}</div>
    {g?<small>PSA medians checked {g.date} · <a href="https://www.pokeinvest.io" target="_blank" rel="noreferrer">Prices by PokeInvest</a></small>:<small>No verified PSA pair for this product yet.</small>}
    {points.length===1?<p>{mode} · {points[0][0]} · {money(cents(points[0][1]))} · One observation in this range</p>:<Chart key={mode+days} data={points}/>}
  </>
}
export function HoldingHistory({lots}:{lots:Lot[]}){
  const {products,board,info,open}=useApp()
  const [id,choose]=useState(''),[days,period]=useState('30')
  const lot=lots.find(l=>l.id===id)||lots[0]
  const p=products.get(lot.product)
  const [record,set]=useState<{id:string;data:Point[]}>()
  useEffect(()=>{
    let ok=true
    if(p)historyFor(p,lot.variant,info?.release).then(data=>{if(ok)set({id:lot.id,data})}).catch(()=>{})
    return ()=>{ok=false}
  },[p,lot.id,lot.variant,info?.release])
  if(!p)return null
  const line=record?.id===lot.id&&record.data.length?record.data:board.history[p.id]?.[lot.variant]||[]
  const points=windowed(line,Number(days))
  const raw=p.variants.find(x=>x[0]===lot.variant)?.[1]
  return <details className="historyPanel" open>
    <summary>Price history · per copy</summary>
    <div className="historyControls"><select aria-label="Chart holding" value={lot.id} onChange={e=>choose(e.target.value)}>
      {lots.map(l=><option key={l.id} value={l.id}>{products.get(l.product)?.name} · {products.get(l.product)?.number} · {finish(l.variant)} · {l.grade||l.condition} · {l.binder}</option>)}
    </select><Segments items={[['7','7D'],['30','30D'],['90','90D'],['0','All']]} value={days} set={period}/></div>
    <button className="link" onClick={()=>open(p,lot.variant)}>{p.set} · Inspect →</button>
    {p.type==='sealed'?<Chart data={points}/>:<Comparison key={lot.id} id={p.id} raw={raw} days={days} data={points}/>}
  </details>
}

import type {Cloud,Mark} from './cloud.ts'
const key='comps.guest.marks.v1'
function guest():Mark[]{
  try{
    const rows=JSON.parse(localStorage.getItem(key)||'[]')
    if(Array.isArray(rows))return rows.filter(m=>m&&/^\d{4}-\d{2}-\d{2}$/.test(m.day)&&[m.raw,m.graded,m.sealed,m.missing].every(Number.isSafeInteger))
  }catch{}
  return []
}
type Slice='total'|'raw'|'graded'|'sealed'
export function Portfolio({cloud}:{cloud:Cloud}){
  const {products,book,offline}=useApp()
  const [view,show]=useState<Slice>('total'),[days,range]=useState('90')
  const [saved,set]=useState(guest)
  const account=cloud.value
  const day=new Date().toISOString().slice(0,10)
  const mark:Mark={day,raw:0,graded:0,sealed:0,missing:0}
  for(const l of book.lots){
    const p=products.get(l.product),price=quote(p,l)
    if(price==null){mark.missing+=l.count;continue}
    mark[l.condition==='Graded'?'graded':p?.type==='sealed'?'sealed':'raw']+=price*l.count
  }
  const old=account?account.snap.marks||[]:saved
  const same=old.some(m=>m.day===day&&m.raw===mark.raw&&m.sealed===mark.sealed&&m.graded===mark.graded&&m.missing===mark.missing)
  const rows=[...old.filter(m=>m.day<day),mark].slice(-730)
  useEffect(()=>{
    if(same||offline||account?.conflict||account?.pending||(!book.lots.length&&!old.length))return
    if(!account){
      try{localStorage.setItem(key,JSON.stringify(rows));set(rows)}catch{}
      return
    }
    if(cloud.busy)return
    const t=setTimeout(()=>void cloud.run('mark',{...mark,rev:account.snap.rev},true),500)
    return ()=>clearTimeout(t)
  },[day,mark.raw,mark.graded,mark.sealed,mark.missing,account?.snap.code,account?.snap.rev,account?.pending,account?.conflict,offline,same,cloud.busy])
  if(!book.lots.length&&!old.length)return null
  const value=(m:Mark,v:Slice)=>v==='total'?m.raw+m.graded+m.sealed:m[v]
  const line=windowed(rows.map(m=>[m.day,value(m,view)/100] as Point),Number(days))
  const first=line[0][1],last=line.at(-1)![1]
  return <section className="portfolio historyPanel">
    <div className="historyControls"><h2>All binders</h2><Segments items={[['7','7D'],['30','30D'],['90','90D'],['0','All']]} value={days} set={range}/></div>
    <div className="comparison">{(['total','raw','graded','sealed'] as const).map(k=>
      <button key={k} aria-pressed={view===k} onClick={()=>show(k)}><small>{k}</small><strong>{money(value(mark,k))}</strong></button>)}</div>
    {line.length>1?<><p>{last>first?'+':''}{money(Math.round((last-first)*100))} since {line[0][0]} · {line.length} observations</p><Chart key={view+days} data={line}/></>:<>
    <div className="allocation">{(['raw','graded','sealed'] as const).map(k=><i key={k} style={{width:100*mark[k]/Math.max(1,value(mark,'total'))+'%'}}/>)}</div>
    <small>First observation · {day}. The trend line starts with a second day.</small></>}
    <p>{account?'Daily automatic snapshots':'Daily snapshots when viewed'} · Includes purchases and sales. Graded copies use saved values. {mark.missing?mark.missing+' unpriced copies excluded.':''} {account?'Private to your account.':'Saved on this device.'}</p>
  </section>
}
