import {useState} from 'react'
import {pages} from './host.ts'
const root='/comps-studio/'
const views=['collection','sets','watchlist','trade','stock','lab','product']
export function link(route:string){
  const [view,...parts]=route.split('/')
  if(location.protocol==='file:')return '#'+route
  if(!pages)return location.pathname+'?view='+encodeURIComponent(route)
  return root+(views.includes(view)?view+'/':'')+(parts.length?'?id='+encodeURIComponent(parts.join('/')):'')
}
export function readRoute(){
  const q=new URLSearchParams(location.search)
  if(location.hash)return location.hash.slice(1)
  if(!pages)return q.get('view')||'discover'
  const view=location.pathname.slice(root.length).split('/')[0]
  return views.includes(view)?view+(q.get('id')?'/'+q.get('id'):''):'discover'
}
export function legacy(){
  if(!location.hash)return
  const url=new URL(link(readRoute()),location.href)
  if(new URLSearchParams(location.search).get('join')==='1')url.searchParams.set('join','1')
  history.replaceState(history.state,'',url)
}

// Store filters with the history entry so Back can reconstruct the same list.
export function useEntry<T>(key:string,initial:T){
  const [value,set]=useState<T>(()=>history.state?.filters?.[key]??initial)
  return [value,(v:T)=>{
    set(v)
    history.replaceState({...history.state,filters:{...history.state?.filters,[key]:v}},'')
  }] as const
}
