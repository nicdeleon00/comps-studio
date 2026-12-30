import {useEffect,useState} from 'react'
import {grades,type Grade} from './planner.ts'
import {Chart,Segments,useApp} from './ui.tsx'
import {historyFor} from './feed.ts'
import type {Point,Lot} from './model.ts'
import {cents,money,windowed,finish} from './model.ts'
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
