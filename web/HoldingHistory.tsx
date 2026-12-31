import {useEffect,useState,useId,useMemo,useRef} from 'react'
import {Search,Check,X} from 'lucide-react'
import {useEntry} from './routes.ts'
import {grades,type Grade} from './planner.ts'
import {Chart,Segments,useApp,Photo} from './ui.tsx'
import {historyFor} from './feed.ts'
import type {Point,Lot} from './model.ts'
import {quote,cents,money,windowed,finish,normalize} from './model.ts'
import {lookupGrade,canCheckGrade} from './cloud.ts'
import bundled from '../public/feed/guide.json' with {type:'json'}
type Reference={id:string;date:string;ten:number;count:number;popDate:string}
type Rate={date:string;total:number;gems:number;tracked:number}
type Feed={grades:Record<string,Grade>;references:Record<string,Reference>;setRates:Record<string,Rate>}
const fallback:Feed={grades,references:bundled.references,setRates:bundled.setRates}
let cache:Promise<Feed>|undefined,version=''
const checked:Record<string,Grade>={}
const refresh='studio-checked-price'
export function useGradeFeed(){
  const {info}=useApp()
  const [rows,set]=useState(fallback)
  const [revision,bump]=useState(0)
  useEffect(()=>{
    const update=()=>bump(n=>n+1)
    window.addEventListener(refresh,update)
    return ()=>window.removeEventListener(refresh,update)
  },[])
  useEffect(()=>{
    if(!info?.release)return
    if(!cache||version!==info.release){
      version=info.release
      cache=fetch('./feed/guide.json?release='+encodeURIComponent(version)).then(r=>r.json()).then((g:Feed)=>g.references&&g.setRates&&Object.keys(g.grades).length>=Object.keys(grades).length?g:fallback).catch(()=>{cache=undefined;return fallback})
    }
    let active=true
    cache.then(g=>{if(active)set(g)})
    return ()=>{active=false}
  },[info?.release])
  return useMemo(()=>({...rows,grades:{...rows.grades,...checked}}),[rows,revision])
}
const licence=<a target="_blank" rel="noreferrer" href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>
const source=(id:string)=>'https://price.cardz.game/api/v1/cards/'+id
export function CheckGrade({id}:{id:number}){
  const {panel}=useApp()
  const [busy,wait]=useState(false),[message,note]=useState('')
  async function run(){
    if(!canCheckGrade()){panel('account');return}
    wait(true);note('')
    try{
      const g=await lookupGrade(id)
      if(!(g.total>0&&g.gems>=0&&g.gems<=g.total&&g.nine>0&&g.ten>0&&g.provider==='PokeInvest'))throw Error('No verified pair.')
      checked[id]=g
      window.dispatchEvent(new Event(refresh))
    }catch(e){note(e instanceof Error?e.message:'Lookup unavailable.')}
    finally{wait(false)}
  }
  return <div className="liveCheck"><button className="link" disabled={busy} onClick={run}>{busy?'Checking sales…':canCheckGrade()?'Check PSA 9, 10 & gem rate':'Sign in for live PSA checks'}</button>{message&&<small role="status">{message}</small>}</div>
}
export function ReferenceCredit({row}:{row:Reference}){
  return <small className="gradeCredit">PSA 10 reference · {row.date} · {row.count.toLocaleString()} PSA 10s on {row.popDate}<br/><a href={source(row.id)} target="_blank" rel="noreferrer">CARDZ Market Cap</a> · Matched by Comps · {licence}</small>
}
export function Benchmark({row}:{row?:Rate}){
  if(!row)return null
  return <small className="gradeCredit"><b>Set benchmark · {(row.gems/row.total*100).toFixed(1)}% PSA 10</b> across {row.tracked} tracked cards. Individual gem rate unknown.<br/><a href="https://pokemonintel.ai/data/" target="_blank" rel="noreferrer">Pokémon Intel (pokemonintel.ai)</a> · Matched sets · {row.date} · {licence}</small>
}
const dailyCache=new Map<string,Promise<Point[]>>()
function history(ref:Reference){
  if(!dailyCache.has(ref.id)){
    const req=fetch(source(ref.id),{signal:AbortSignal.timeout(10000),credentials:'omit',redirect:'error'}).then(r=>r.json()).then(d=>{
      if(d.id!==ref.id||!Array.isArray(d.historyDaily))throw Error()
      const days=new Map<string,number>()
      for(const p of d.historyDaily)if(p.priceStatus==='ready'&&Number.isFinite(p.priceUsd)&&p.priceUsd>0&&p.priceUsd<1e7&&typeof p.at==='string'&&Number.isFinite(Date.parse(p.at)))days.set(p.at.slice(0,10),p.priceUsd)
      return [...days].sort(([a],[b])=>a.localeCompare(b))
    }).catch(()=>{dailyCache.delete(ref.id);return []})
    if(dailyCache.size>64)dailyCache.clear()
    dailyCache.set(ref.id,req)
  }
  return dailyCache.get(ref.id)!
}
export function Comparison({id,raw,data,days}:{id:number;raw?:number|null;data:Point[];days:string}){
  const {grades,references,setRates}=useGradeFeed()
  const card=useApp().products.get(id)
  const g=grades[id],ref=references[id]
  const [selected,pick]=useState('Raw'),[daily,series]=useState<{id:string;points:Point[]}>()
  const mode=selected==='PSA 10'&&!g&&ref?'Daily':selected
  useEffect(()=>{
    if(mode!=='Daily'||!ref)return
    let active=true
    history(ref).then(points=>{if(active)series({id:ref.id,points})})
    return ()=>{active=false}
  },[mode,ref])
  const values=daily?.id===ref?.id?daily?.points:undefined
  const points:Point[]=mode==='Raw'?data:mode==='Daily'&&ref?windowed(values?.length?values:[[ref.date,ref.ten]],Number(days)):g?windowed((g.history||[[g.date,g.nine,g.ten]]).map(t=>[t[0],t[mode==='PSA 9'?1:2]] as Point),Number(days)):[]
  return <>
    <div className="comparison">{['Raw','PSA 9','PSA 10'].map((name,i)=>
      <button key={name} disabled={i===1?!g:i===2?!g&&!ref:false} aria-pressed={mode===name||(mode==='Daily'&&i===2)} onClick={()=>pick(name)}>
        <small>{name}</small><strong>{money(cents(i===0?raw:i===1?g?.nine:mode==='Daily'?ref?.ten:g?.ten??ref?.ten))}</strong>
      </button>)}</div>
    {ref&&g&&<button className="link dailyToggle" onClick={()=>pick(mode==='Daily'?'PSA 10':'Daily')}>{mode==='Daily'?'Show weekly PSA 10 medians':'View daily PSA 10 history ↗'}</button>}
    {g&&mode!=='Daily'&&<small className="gradeCredit">PSA medians checked {g.date} · {(100*g.gems/g.total).toFixed(1)}% gem rate · <a href={g.provider?'https://www.pokeinvest.io':g.url} target="_blank" rel="noreferrer">{g.provider?'Prices by PokeInvest':'Last Sold'}</a></small>}
    {ref&&(!g||mode==='Daily')&&<ReferenceCredit row={ref}/>}
    {!g&&<><Benchmark row={card&&card.type==='en'?setRates[card.setID]:undefined}/><CheckGrade id={id}/></>}
    {mode==='Daily'&&!values?<p role="status">Loading daily history…</p>:points.length===1?<p>{mode==='Daily'?'PSA 10':mode} · {points[0][0]} · {money(cents(points[0][1]))} · One observation in this range</p>:<Chart key={mode+days} data={points}/>}
  </>
}
function HoldingPicker({lots,lot,choose}:{lots:Lot[];lot:Lot;choose:(id:string)=>void}){
  const {products}=useApp()
  const [editing,edit]=useState(false),[query,change]=useState(''),[active,move]=useState(0)
  const trigger=useRef<HTMLButtonElement>(null),root=useRef<HTMLDivElement>(null),list=useId()
  const index=useMemo(()=>lots.flatMap(copy=>{
    const card=products.get(copy.product)
    if(!card)return []
    const label=[card.set,card.number,finish(copy.variant),copy.grade||copy.condition,copy.binder].filter(Boolean).join(' · ')
    return [{card,copy,label,key:normalize([card.key,label,card.code,copy.variant].join(' '))}]
  }),[lots,products])
  const current=index.find(e=>e.copy.id===lot.id)
  function close(focus=true){
    edit(false);change('');move(0)
    if(focus)requestAnimationFrame(()=>trigger.current?.focus({preventScroll:true}))
  }
  useEffect(()=>{
    if(!editing)return
    const outside=(e:PointerEvent)=>{if(!root.current?.contains(e.target as Node))close(false)}
    document.addEventListener('pointerdown',outside)
    return ()=>document.removeEventListener('pointerdown',outside)
  },[editing])
  useEffect(()=>{if(editing)document.getElementById(list+'-'+active)?.scrollIntoView({block:'nearest'})},[editing,list,query,active])
  if(!current)return null
  const words=normalize(query).split(' ').filter(Boolean)
  const matches=editing?index.filter(row=>words.every(w=>row.key.includes(w))):[]
  const results=matches.slice(0,8)
  function select(i:number){
    const row=results[i]
    if(row){choose(row.copy.id);close()}
  }
  return <div className="holdingPicker" ref={root} onBlur={e=>{if(editing&&e.relatedTarget&&!e.currentTarget.contains(e.relatedTarget))close(false)}}>
    {!editing?<button type="button" className="chartCopy" ref={trigger} aria-label={'Change chart card, '+current.card.name} aria-haspopup="listbox" onClick={()=>edit(true)}>
      <Photo p={current.card}/><span><strong>{current.card.name}</strong><small>{current.label}</small></span><Search size={18} aria-hidden/>
    </button>:<>
      <div className="holdingInput"><Search size={17}/><input type="text" role="combobox" aria-expanded="true" aria-controls={list} aria-activedescendant={results[active]?list+'-'+active:undefined} aria-autocomplete="list" aria-label="Search chart cards" placeholder="Name, set, number or binder" autoComplete="off" autoFocus value={query} onChange={e=>{change(e.target.value);move(0)}}
        onKeyDown={e=>{
          if(e.nativeEvent.isComposing)return
          if(e.key==='Escape'){e.preventDefault();e.stopPropagation();close()}
          if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();move(n=>Math.max(0,Math.min(results.length-1,n+(e.key==='ArrowDown'?1:-1))))}
          if(e.key==='Enter'){e.preventDefault();select(active)}
        }}/>
        <button aria-label="Cancel card search" onClick={()=>close()}><X size={18}/></button></div>
      <div className="holdingMatches">
        <small role="status">{matches.length>8?'First 8 of '+matches.length.toLocaleString()+' · Keep typing to narrow':matches.length?matches.length+' matching '+(matches.length===1?'entry':'entries'):'No match in these holdings'}</small>
        <div role="listbox" id={list} aria-label="Matching holdings">
          {results.map(({card,copy,label},i)=><button type="button" className="chartCopy" key={copy.id} tabIndex={-1} id={list+'-'+i} role="option" aria-selected={i===active} onMouseDown={e=>e.preventDefault()} onClick={()=>select(i)}>
            <Photo p={card}/><span><strong>{card.name}</strong><small>{label}</small></span>{lot.id===copy.id&&<Check size={16}/>}
          </button>)}
        </div>
      </div>
    </>}
  </div>
}
export function HoldingHistory({lots}:{lots:Lot[]}){
  const {products,board,info,open}=useApp()
  const [id,choose]=useEntry('chartLot',''),[days,period]=useEntry('chartPeriod','30')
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
    <div className="historyControls"><HoldingPicker lots={lots} lot={lot} choose={choose}/><Segments items={[['7','7D'],['30','30D'],['90','90D'],['0','All']]} value={days} set={period}/></div>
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
