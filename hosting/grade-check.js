import {verified,pairedHistory,mergeHistory} from './prices.js'
const server=Deno.env.get('SUPABASE_URL')
const key=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
const cors={'access-control-allow-origin':'https://nicdeleon00.github.io','access-control-allow-methods':'POST, OPTIONS','access-control-allow-headers':'apikey,authorization,content-type','cache-control':'no-store'}
const reply=(status,body)=>Response.json(body,{status,headers:cors})
async function db(path,body,method='POST'){
  const r=await fetch(server+'/rest/v1/'+path,{method,headers:{apikey:key,Authorization:'Bearer '+key,'content-type':'application/json'},body:JSON.stringify(body)})
  if(!r.ok)throw Error('Reservation unavailable')
  if(method==='POST')return await r.json()
}
async function query(name,card){
  const r=await fetch('https://www.pokeinvest.io/mcp',{method:'POST',redirect:'error',signal:AbortSignal.timeout(6000),headers:{'content-type':'application/json',accept:'application/json, text/event-stream'},
    body:JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/call',params:{name,arguments:{card}}})})
  if(!r.ok)throw Error('Provider unavailable')
  const info=(await r.json()).result?.structuredContent
  if(!info||/quota|limit|too many/i.test(String(info.error)))throw Error('Provider unavailable')
  return info
}
Deno.serve(async req=>{
  if(req.method==='OPTIONS')return new Response(null,{headers:cors})
  if(req.method!=='POST')return reply(405,{message:'Use POST.'})
  const authorization=req.headers.get('authorization')
  if(!authorization?.startsWith('Bearer '))return reply(401,{message:'Sign in to check grades.'})
  try{
    const who=await fetch(server+'/auth/v1/user',{headers:{apikey:key,authorization},redirect:'error'})
    if(!who.ok)return reply(401,{message:'Please sign in again.'})
    const user=await who.json()
    if(!user.id||!user.email||user.is_anonymous)return reply(403,{message:'Sign in to check grades.'})
    if(Number(req.headers.get('content-length'))>96)return reply(413,{message:'Invalid ID.'})
    const id=(await req.json().catch(()=>null))?.id
    if(!Number.isSafeInteger(id)||id<1||id>9999999)return reply(400,{message:'Invalid ID.'})
    const shard=await fetch('https://nicdeleon00.github.io/comps-studio/feed/lookup-'+id%64+'.json',{redirect:'error',signal:AbortSignal.timeout(3500)})
    if(!shard.ok)throw Error('Unavailable')
    const title=(await shard.json())[id]
    if(!title||typeof title!=='string')return reply(404,{message:'No catalog match.'})
    const reservation=await db('rpc/reserve_grade',{requester_id:user.id,product_id:id})
    if(reservation.limit)return reply(429,{message:'Free checks are used up for today. Try tomorrow.'})
    if(reservation.busy)return reply(409,{message:'Check already started. Try again shortly.'})
    if(!reservation.reserved)return reply(reservation.message?404:200,reservation)
    const day=reservation.reserved
    const path='studio_grade_cache?product=eq.'+id+'&day=eq.'+day
    let row
    try{
      row=verified({id},await query('get_card_prices',title),day)
      if(row){
        let points=[]
        try{points=pairedHistory(id,row,await query('get_price_history',row.pi))}catch{}
        row.history=mergeHistory(row,points)
      }
    }catch{
      await db(path,{response:{message:'Source unavailable today. Try tomorrow.'}},'PATCH')
      return reply(503,{message:'Source unavailable today. Try tomorrow.'})
    }
    const response=row||{message:'No exact match with enough PSA sales and population data today.'}
    await db(path,{response},'PATCH')
    return reply(row?200:404,response)
  }catch{return reply(503,{message:'Grade check temporarily unavailable.'})}
})
