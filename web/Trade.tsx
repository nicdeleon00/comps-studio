import {useState} from 'react'
import {ArrowLeftRight} from 'lucide-react'
import type {Cloud,Card} from './cloud.ts'
import {useApp,Photo} from './ui.tsx'
import {money,quote,finish} from './model.ts'

export function Trade({cloud}:{cloud:Cloud}){
  const {panel,products,notice}=useApp()
  const {value,run,busy,error}=cloud
  const [peer,choose]=useState('')
  const [ids,pick]=useState<string[][]>([[],[]])
  const [limits,extend]=useState([40,40])
  const [terms,filter]=useState(['',''])
  const friends=value?.snap.friends.filter(f=>f.status==='friends')||[]
  const friend=friends.find(f=>f.code===peer)||(!peer?friends[0]:undefined)
  const trades=value?.snap.trades||[]
  const lists:Card[][]=[value?.snap.book.lots.filter(c=>c.count>0&&value.snap.shared.includes(c.binder))||[],friend?.cards||[]]
  const selected=lists.map((list,i)=>list.filter(c=>ids[i].includes(c.id)))
  const disabled=!!(busy||value?.pending||value?.conflict)
  const price=(c?:Card)=>c?quote(products.get(c.product),{id:c.id,product:c.product,binder:c.binder,condition:c.condition,grade:c.grade,variant:c.variant,count:1,added:0}):undefined
  const [a,b]=selected.map(side=>side.some(c=>price(c)==null)?undefined:side.reduce((n,c)=>n+price(c)!,0))
  const ready=selected.every((side,i)=>side.length>0&&side.length===ids[i].length)
  function toggle(i:number,id:string){
    pick(ids.map((side,k)=>i!==k?side:side.includes(id)?side.filter(x=>x!==id):[...side,id]))
  }
  const row=(c:Card)=>{
    const p=products.get(c.product)
    return <div className="swapCard">{p&&<Photo p={p}/>}<span><strong>{p?.name} {p?.number}</strong><small>{p?.set} · {finish(c.variant)} · {c.grade||c.condition}</small><small>{c.binder} · {money(price(c))}</small></span></div>
  }
  return <div className="desk">
    <div className="sectionHead"><h1>Trade desk</h1><button className="secondary" onClick={()=>panel('account')}>{value?'Friends & sharing':'Sign in to trade'}</button></div>
    {!friends.length?<section className="deskIntro"><ArrowLeftRight size={34}/><h2>Trade with a friend</h2><p>Connect by friend code and share a binder. Pick cards from each collection, then send your offer. Both collectors confirm after the handoff.</p>
    <button className="primary" onClick={()=>panel('account')}>{value?'Add friend':'Connect an account'}</button></section>:<>
    <p>Choose up to 20 shared holdings per side. Each selection trades one copy. Both people confirm after the handoff.</p>
    <div className="peers">{friends.map(f=><button key={f.code} aria-pressed={friend===f} onClick={()=>{choose(f.code);pick([[],[]]);filter(['',''])}}>{f.code} · {f.cards.length} shared</button>)}</div>
    {friend&&<>
    <div className="exchangeGrid">{lists.map((list,i)=>{
      const matches=list.filter(c=>!ids[i].includes(c.id)&&[products.get(c.product)?.key,c.binder,c.grade,c.condition,c.variant].join(' ').toLowerCase().includes(terms[i].trim().toLowerCase()))
      const chosen=selected[i]
      return <section key={i}><div className="sectionHead"><h2>{i?'You receive':'You give'}</h2><b>{money(i?b:a)}</b></div>
      <small>{chosen.length} of 20 selected</small>
      {chosen.map(c=><button key={c.id} className="tradeSelection" onClick={()=>toggle(i,c.id)}>{row(c)}<span>Remove</span></button>)}
        <input type="search" placeholder={i?'Search their binder':'Search your binder'} value={terms[i]} onChange={e=>filter(terms.map((v,k)=>k===i?e.target.value:v))}/>
        <div className="swapList">{matches.slice(0,limits[i]).map(c=><button className="pickSwap" key={c.id} disabled={chosen.length>=20} onClick={()=>toggle(i,c.id)}>{row(c)}</button>)}
        {matches.length>limits[i]&&<button className="secondary" onClick={()=>extend(limits.map((v,k)=>k===i?v+40:v))}>Show more · {matches.length-limits[i]} left</button>}
        {!matches.length&&<p>{chosen.length===list.length&&list.length?'All shared cards selected.':list.length?'No matching cards.':i?'Your friend has no shared cards.':'Share a binder in Friends & sharing.'}</p>}</div>
      </section>})}</div>
    <div className="dealBar"><strong>{!ready?'Select both cards':a==null||b==null?'Market comparison unavailable':a===b?'Even trade':money(Math.abs(a-b))+(a>b?' more going out':' more coming in')}</strong>
    <button className="primary" disabled={disabled||!ready} onClick={async()=>{
      if(await run('propose',{code:friend.code,giving:ids[0],receiving:ids[1],op:crypto.randomUUID()})){
        pick([[],[]]);notice('Offer sent to '+friend.code)
      }
    }}>Send offer</button></div></>}</>}
    {error&&<p role="alert">{error}</p>}
      {trades.length > 0 && <h3>Offers</h3>}
      {trades.map((t) => (
        <div className="exchange" key={t.id}>
          <strong>
            {t.code} · {t.stage}
          </strong>
          <small>You give</small>
          {(t.outgoing ? t.giving??[t.give] : t.receiving??[t.take]).map(c=><div key={c.id}>{row(c)}</div>)}
          <small>You receive</small>
          {(t.outgoing ? t.receiving??[t.take] : t.giving??[t.give]).map(c=><div key={c.id}>{row(c)}</div>)}
          <div className="actions">
            {t.stage === 'proposed' && !t.outgoing && (
              <button
                className="primary"
                disabled={disabled}
                onClick={() => void run('accept', { id: t.id })}
              >
                Accept
              </button>
            )}
            {t.stage === 'accepted' &&
              (t.confirmed ? (
                'Waiting for friend'
              ) : (
                <button
                  className="primary"
                  disabled={disabled}
                  onClick={() => {
                    if (
                      confirm(
                        'Have you exchanged these cards in person? Both collections update once you both confirm.',
                      )
                    )
                      void run('confirm', { id: t.id })
                  }}
                >
                  <ArrowLeftRight size={16} /> Confirm exchange
                </button>
              ))}
            {['accepted', 'proposed'].includes(t.stage) && (
              <button className="link" disabled={disabled} onClick={() => void run('cancel', { id: t.id })}>
                {t.outgoing ? 'Cancel' : 'Decline'}
              </button>
            )}
          </div>
        </div>
      ))}
  </div>
}
