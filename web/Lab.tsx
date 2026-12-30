import { useMemo, useState, useEffect } from 'react'
import { ArrowUpRight, ChevronRight, Scale } from 'lucide-react'
import { findProducts, money, quote, cents, inputMoney } from './model.ts'
import type { Product } from './model.ts'
import { useApp, Photo, Segments } from './ui.tsx'
import { plan, grading, grades as bundled, rates, formats, printStatus, type Grade as Row } from './planner.ts'
import './lab.css'

const pct=(ratio:number)=>(ratio*100).toFixed(1)+'%'
const signed=(n:number)=>(n>0?'+':'')+money(n)
function Reference({sid}:{sid?:string}){
  return <details className="labNotes"><summary>How to read these estimates</summary>
    <p>Return is the average gross market value of modeled pulls divided by the product price. A few expensive cards can pull this average far above a typical opening. It isn’t the probability of making money.</p>
    <p>We assume independent packs and equal odds within each rarity. We count four common and three uncommon cards, approximate the rare slot after double and ultra rares, and omit reverse foils, unmodeled rarities, accessories, promos, taxes and selling costs. The first tracked printing supplies each card’s value. A higher rarity can share a pack with another hit.</p>
    <p>MSRP uses reference prices for standard formats, without claiming availability. Use your offer for local discounts. The set plan compares up to 144 packs of each single format, then fills missing cards with singles. Duplicate resale is excluded. Ownership counts one copy per catalog entry, any finish.</p>
    <a href="https://tcgrate.com/pokemon/pull-rates/" target="_blank" rel="noreferrer">Pull rates ↗</a>
    {sid==='23237'&&<> · <a href="https://www.pokebeach.com/2023/09/scarlet-violet-151-complete-set-guide-card-images-products-demigod-packs-store-giveaways-and-more" target="_blank" rel="noreferrer">151 product details ↗</a></>}
  </details>
}
function Field({name,value,set}:{name:string;value:string;set:(s:string)=>void}){
  return <label>{name}<input inputMode="decimal" placeholder="Enter" value={value} onChange={e=>set(e.target.value)} /></label>
}
function Metric({name,value}:{name:string;value:string}){
  return <div><small>{name}</small><strong>{value}</strong></div>
}
function Basis({retail,set}:{retail:boolean;set:(v:boolean)=>void}){
  return <Segments items={[[ 'market','Resale'],['retail','MSRP']]} value={retail?'retail':'market'} set={s=>set(s==='retail')}/>
}
function PackList({retail,set}:{retail:boolean;set:(v:boolean)=>void}){
  const {sets,book,go}=useApp()
  const [sort,order]=useState('return')
  const list=useMemo(()=>Object.keys(rates).flatMap(sid=>{
    if(retail&&printStatus(sid))return []
    const model=plan(sets.get(sid)||[],book,sid,retail)
    const offer=model.options[0]
    if(!offer)return []
    return [{...offer,sid,model,p:sets.get(sid)!.find(p=>p.id===offer.id)!}]
  }).sort((a,b)=>sort==='value'?b.model.ev-a.model.ev:sort==='cheap'?a.price/a.packs-b.price/b.packs:b.returnRate-a.returnRate),[sets,book,retail,sort])
  const top=list[0]
  if(!top)return <p>Sealed product prices unavailable.</p>
  return <>
    <div className="labControls"><Basis retail={retail} set={set}/><select aria-label="Sort products" value={sort} onChange={e=>order(e.target.value)}>
      <option value="return">Highest return</option><option value="value">Most value per pack</option><option value="cheap">Lowest pack price</option>
    </select></div>
    <button className="labHero" onClick={()=>go('lab/set/'+top.sid)}>
      <Photo p={top.p}/><div><small>{sort==='return'?'Highest modeled return':sort==='value'?'Highest pack value':'Lowest pack price'} · {retail?'Reference MSRP':'Resale'}</small><h2>{top.name}</h2>
        <div className="labMetrics"><Metric name="Cost / pack" value={money(Math.round(top.price/top.packs))}/><Metric name="Value / pack" value={money(top.model.ev)}/><Metric name="Return" value={pct(top.returnRate)}/></div>
        <span>Compare formats & finish this set →</span>
      </div>
    </button>
    <p className="labHint">Best cost per pack for each modeled set. Return uses average pull value before fees. Even a high average can come from a handful of very rare cards.</p>
    <div className="labRows">
    {list.map((o,i)=><button className="labRow" key={o.sid} onClick={()=>go('lab/set/'+o.sid)}>
      <em>{String(i+1).padStart(2,'0')}</em><Photo p={o.p}/><div><strong>{o.p.set}</strong>{printStatus(o.sid)&&<small>{printStatus(o.sid)}</small>}<small>{o.name} · {o.packs} {o.packs===1?'pack':'packs'}</small>
        <div className="labTrack"><i style={{width:Math.min(100,100*o.returnRate)+'%'}}/></div></div>
      <Metric name="Cost / pack" value={money(Math.round(o.price/o.packs))}/><Metric name="Value / pack" value={money(o.model.ev)}/><Metric name="Return" value={pct(o.returnRate)}/><ChevronRight size={16}/>
    </button>)}</div><Reference/>
  </>
}
function SetPlanner({sid,retail,set}:{sid:string;retail:boolean;set:(v:boolean)=>void}){
  const {sets,book,open,go,products}=useApp()
  const [ask,price]=useState(''),[count,packs]=useState('1')
  const list=sets.get(sid)||[]
  const retired=printStatus(sid)
  const model=plan(list,book,sid,retail&&!retired,{price:inputMoney(ask)??0,packs:Number(count)})
  const {need,best,singles,total}=model
  const [filter,search]=useState('')
  const matches=Array.from(sets.entries()).filter(([,v])=>v.some(p=>p.type!=='sealed')&&v[0].set.toLowerCase().includes(filter.toLowerCase())).sort((a,b)=>a[1][0].set.localeCompare(b[1][0].set))
  return <>
    <div className="labControls"><input type="search" placeholder="Find a set" aria-label="Find a set" value={filter} onChange={e=>search(e.target.value)}/>{!retired&&rates[sid]&&<Basis retail={retail} set={set}/>}</div>
    {filter&&<div className="labMatches">{matches.slice(0,12).map(([k,v])=><button key={k} onClick={()=>go('lab/set/'+k)}>{v[0].set} · {v[0].code}</button>)}{!matches.length&&'No sets found.'}</div>}
    <div className="labPanel">
      <small>{total-need.length} of {total} owned · {need.length} missing</small>
      <h2>{list[0]?.set}</h2>
      {retired&&<><strong className="printNote">{retired}</strong><p>Only resale or actual offers are used for this set.</p>
      {list.some(p=>formats[p.id]?.retail>0)&&<details className="labNotes"><summary>Historical retail prices</summary>
        {list.filter(p=>formats[p.id]?.retail>0).map(p=><p key={p.id}>{p.name} · {money(formats[p.id].retail)}</p>)}</details>}</>}
      <div className="labTrack"><i style={{width:pct(total?(total-need.length)/total:0)}}/></div>
      <div className="labMetrics"><Metric name="Buy singles" value={money(singles)}/><Metric name="Lowest estimate" value={money(best.total)}/><Metric name="Expected savings" value={money(singles-best.total)}/></div>
      <strong className="labDecision">{!need.length?'Set complete':!model.options.length?'Singles estimate only':best.qty?best.qty+' × '+best.name+' then buy missing singles':'Buy the missing singles'}</strong>
      <p>{!need.length?'Every catalog entry is represented.':!model.options.length?'No supported pack odds or product prices for this selection.':best.qty?best.newCards.toFixed(1)+' expected new cards. Allow '+money(best.remaining)+' for remaining singles.':'Opening sealed products costs more on average than the missing cards they replace.'}</p>
      {model.unpriced>0&&<p>{model.unpriced} missing cards have no quote and are excluded from totals.</p>}
      <button className="link" onClick={()=>go('sets/'+sid)}>View full set <ArrowUpRight size={15}/></button>
    </div>
    {rates[sid]&&<>
      <h3>Compare a local offer</h3>
      <div className="labFields"><Field name="Box or pack price ($)" value={ask} set={price}/><Field name="Packs of this set" value={count} set={packs}/></div>
      {ask&&!model.options.some(o=>o.id===0)&&<p>Enter a positive price and 1–144 whole packs.</p>}
      <h3>Open one product, then buy singles</h3>
      {model.options.map(o=><button className="labFormat" key={o.id} disabled={!o.id} onClick={()=>o.id&&open(products.get(o.id)!)}>
        <div><strong>{o.name}</strong><small>{money(o.price)} · {o.packs} packs · {pct(o.returnRate)} return</small></div>
        <Metric name="Pull value" value={money(o.ev)}/><Metric name="New cards" value={o.newCards.toFixed(1)}/><Metric name="Finish total" value={money(o.total)}/>
      </button>)}
      <details className="labNotes"><summary>Inside a pack · {money(model.ev)} estimated</summary>
      {model.rows.map(g=><p key={g.rarity}>{g.rarity} · {g.weight>=1?g.weight+' slots':'~1 in '+(1/g.weight).toFixed(1)} · {money(Math.round(g.ev))} expected</p>)}
      <p>{model.excluded} entries outside modeled slots. These stay on the singles list.</p></details>
    </>}
    {rates[sid]&&<Reference sid={sid}/>}
    <h3>Missing singles · {need.length}</h3>
    {need.map(p=><button className="labSingle" key={p.id} onClick={()=>open(p)}><span>{p.name} · {p.number}</span><strong>{money(quote(p))}</strong></button>)}
  </>
}
function Credit(){
  return <a className="piCredit" href="https://www.pokeinvest.io" target="_blank" rel="noreferrer">Prices by PokeInvest</a>
}
function Grade({card,printing,snap}:{card:Product;printing?:string;snap?:Row}){
  const {open}=useApp()
  const raw=cents(card.variants.find(x=>encodeURIComponent(x[0])===printing)?.[1])??quote(card)
  const [inputs,set]=useState([raw?String(raw/100):'',String(snap?.nine??''),String(snap?.ten??''),snap?(100*snap.gems/snap.total).toFixed(2):'', snap&&snap.gems/snap.total>.85?((100-100*snap.gems/snap.total)/2).toFixed(2):'15',raw?String(raw/100):'','30','13'])
  const [a,b,c,g,r,l,k,f]=inputs.map(s=>inputMoney(s)??NaN)
  const verdict=grading(a,b,c,g/100,l,r/100,k,f/100)
  return <div className="gradeSplit">
    <div className="labPanel">
      <button className="gradeArt" onClick={()=>open(card)}><Photo p={card} big/></button>
      <small>{card.set} · {card.number}</small><h2>{card.name}</h2>
      {snap?<p><a target="_blank" rel="noreferrer" href={snap.url}>{snap.provider?'Sales detail':'Last Sold'} ↗ · {snap.date}</a><br/>{snap.gems.toLocaleString()} PSA 10s / {snap.total.toLocaleString()} graded. {snap.provider?<><br/><Credit/><br/>Population {snap.popDate}<br/>Latest PSA 9 sale {snap.nineDate} · {snap.nineSales} sales<br/>Latest PSA 10 sale {snap.tenDate} · {snap.tenSales} sales</>:'Historical snapshot. Verify before submitting.'}</p>:<p>Enter recent PSA sales for this exact printing and your gem estimate.</p>}
    </div>
    <div>
      {verdict?<div className="labPanel" aria-live="polite">
        <small>Expected difference vs. selling raw</small>
        <h2 className={verdict.gain>0?'up':'down'}>{signed(verdict.gain)}</h2>
        <strong>{verdict.gain>0?'Grading has the higher estimate':'Keep it raw'}</strong>
        <div className="labMetrics"><Metric name="If PSA 9" value={signed(verdict.nine)}/><Metric name="If PSA 10" value={signed(verdict.ten)}/><Metric name="Break-even gem" value={verdict.threshold==null?'—':verdict.threshold>100-r/100?'Unreachable':Math.max(0,verdict.threshold).toFixed(1)+'%'}/></div>
      </div>:<p role="status">Enter raw, PSA 9 and PSA 10 values. Gem and below-9 chances must total 100% or less.</p>}
      <div className="labFields">{['Raw ($)','PSA 9 ($)','PSA 10 ($)','Gem rate (%)','Below 9 chance (%)','Below 9 sale ($)','Grading + shipping ($)','Selling fees (%)'].map((label,i)=><Field key={label} name={label} value={inputs[i]} set={v=>set(inputs.map((x,n)=>n===i?v:x))}/>)}</div>
      <p className="labHint">Gem rate describes submitted cards, not the condition of yours. The remaining probability goes to PSA 9. Below-9 sale defaults to raw. Adjust fees, condition risk and selling costs before deciding.</p>
    </div>
  </div>
}
function Grades({id,printing}:{id:string;printing?:string}){
  const {products,all,go,book,info}=useApp()
  const [grades,update]=useState<Record<string,Row>>(bundled)
  const [limit,more]=useState(35)
  useEffect(()=>{
    if(!info?.release)return
    const ctl=new AbortController()
    fetch('./feed/guide.json?release='+encodeURIComponent(info.release),{signal:ctl.signal}).then(r=>r.json()).then(data=>{
      if(data.grades&&Object.keys(data.grades).length>=Object.keys(bundled).length)update(data.grades)
    }).catch(()=>{})
    return ()=>ctl.abort()
  },[info?.release])
  const card=products.get(+id)
  const [q,search]=useState('')
  const owned=new Set(book.lots.map(l=>l.product))
  const picks=Object.keys(grades).map(k=>products.get(+k)!).filter(Boolean).sort((a,b)=>Number(owned.has(b.id))-Number(owned.has(a.id))||(quote(b)??0)-(quote(a)??0))
  const found=q?[...new Set([...findProducts(picks,q,'all',16),...findProducts(all,q,'all',40)])].filter(p=>p.type!=='sealed').slice(0,22):picks.slice(0,limit)
  return <>
    <input className="labSearch" type="search" aria-label="Find a card" placeholder="Find a card by name, number or set…" value={q} onChange={e=>search(e.target.value)}/>
    {card&&!q?<><button className="link" onClick={()=>go('lab/grade')}>← All graded snapshots</button><Grade key={id+grades[id]?.date} card={card} printing={printing} snap={grades[id]}/></>:<>
      <p className="labHint"><Credit/> · {picks.length.toLocaleString()} matched cards. Your cards appear first. Daily rotation, with dates per card. Search any other card to use your own comps.</p>
      {!found.length&&<p>No cards found.</p>}
      {found.map(p=>{
        const g=grades[p.id]
        return <button className="labRow gradeRow" key={p.id} onClick={()=>go('lab/grade/'+p.id)}>
          <Photo p={p}/><div><strong>{p.name}</strong><small>{p.set} · {p.number}</small>{g&&<small>{g.provider??'Last Sold'} · {g.date}</small>}</div><Metric name="Raw"  value={money(quote(p))}/><Metric name="PSA 9" value={money(cents(g?.nine))}/><Metric name="PSA 10" value={money(cents(g?.ten))}/><Metric name="Gem" value={g?pct(g.gems/g.total):'Enter'}/>
        </button>
      })}
      {!q&&found.length<picks.length&&<button className="secondary" onClick={()=>more(limit+50)}>Show more cards</button>}
    </>}
  </>
}
function SetPicker(){
  const {go,book,sets}=useApp()
  const [q,search]=useState('')
  const [limit,more]=useState(24)
  const owned=new Set(book.lots.map(l=>l.product))
  const matches=[...sets.entries()].flatMap(([id,entries])=>{
    const cards=entries.filter(c=>c.type!=='sealed')
    if(!cards.length)return []
    const {set,code,type}=cards[0]
    if(![set,code,id].join(' ').toLowerCase().includes(q.trim().toLowerCase()))return []
    const count=cards.filter(c=>owned.has(c.id)).length
    return [{id,set,code,type,count,total:cards.length,pinned:book.pins?.includes(id)??false,supported:!!rates[id]}]
  }).sort((a,b)=>Number(b.pinned)-Number(a.pinned)||b.count/b.total-a.count/a.total||Number(b.supported)-Number(a.supported)||a.set.localeCompare(b.set))
  return <>
    <h3>Choose a set</h3>
    <p>Pinned sets come first, then your most complete sets.</p>
    <input aria-label="Find a set" className="labSearch" type="search" placeholder="Set name or code" value={q} onChange={e=>search(e.target.value)}/>
    {matches.slice(0,limit).map(m=><button className="labSingle" key={m.id} onClick={()=>go('lab/set/'+m.id)}>
      <span><strong>{m.pinned?'★ ':''}{m.set}</strong><small>{m.type==='en'?'EN':'JP'} · {m.code} · {m.supported?'Packs + singles':'Singles'} {printStatus(m.id)}</small></span>
      <span>{m.count}/{m.total}</span>
    </button>)}
    {!matches.length&&<p>No matching sets.</p>}
    {matches.length>limit&&<button className="secondary" onClick={()=>more(limit+24)}>Show more sets</button>}
  </>
}
export function Lab({path}:{path:string}){
  const {go,sets}=useApp()
  const [,mode='packs',id,printing]=path.split('/')
  const [retail,set]=useState(false)
  return <section className="collectorLab">
    <span className="eyebrow"><Scale size={15}/> Comps / Research</span>
    <h1>Collector lab</h1>
    <Segments items={[[ 'packs','Open packs'],['grade','Grade cards'],['set','Finish a set']]} value={mode} set={s=>go('lab/'+s)}/>
    {mode==='set'?(sets.has(id)?<SetPlanner key={id} sid={id} retail={retail} set={set}/>:<SetPicker/>):mode==='grade'?<Grades key={id} id={id} printing={printing}/>:<PackList retail={retail} set={set}/>}
  </section>
}
