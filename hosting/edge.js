// Server-only storage. Browser and iPhone JWTs are verified by subscription().
const secret = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
const db = Deno.env.get('SUPABASE_URL') + '/rest/v1/studio_objects?'
async function rest(query,method='GET',data,prefer='return=representation'){
  const r=await fetch(db+query,{method,headers:{apikey:secret,Authorization:'Bearer '+secret,
    'Content-Type':'application/json',Prefer:prefer},body:data&&JSON.stringify(data)})
  if(!r.ok) throw Error('Storage '+r.status)
  return r.status===204?[]:r.json()
}
const where=k=>'key=eq.'+encodeURIComponent(k)
const bucket={
  async get(k){
    const [row]=await rest(where(k))
    return row&&{etag:row.etag,uploaded:new Date(row.touched),json:()=>JSON.parse(row.value),text:()=>row.value}
  },
  async head(k){
    const [row]=await rest(where(k)+'&select=touched')
    return row&&{uploaded:new Date(row.touched)}
  },
  async put(key,value,opts={}){
    const body={key,value,etag:crypto.randomUUID(),touched:new Date().toISOString()}
    const only=opts.onlyIf
    const rows=only?.etagMatches?
      await rest(where(key)+'&etag=eq.'+only.etagMatches+'&select=etag','PATCH',body):
      await rest('on_conflict=key&select=etag','POST',body,
      'return=representation,resolution='+(only?'ignore':'merge')+'-duplicates')
    return rows[0]||null
  },
  async delete(k){await rest(where(k),'DELETE')},
  async list({prefix,limit=100,cursor=0}){
    const rows=await rest('select=key,touched&order=key.asc&key=like.'+encodeURIComponent(prefix)+'*&limit='+limit+'&offset='+cursor)
    return {objects:rows.map(r=>({key:r.key,uploaded:new Date(r.touched)})),truncated:rows.length===limit,cursor:cursor+limit}
  }
}
let zipPlaces,storeGrid,loading
async function directory(){
  if(!loading) loading=(async()=>{
    const source='https://raw.githubusercontent.com/nicdeleon00/comps-studio/9704bef02d823adf2aa52ed132b80e225881397a/hosting/'
    const [places,stores]=await Promise.all(['us-zips','dg-stores'].map(async n=>{
      const r=await fetch(source+n+'.json',{signal:AbortSignal.timeout(10000)})
      if(!r.ok) throw Error('Directory '+r.status)
      return r.json()
    }))
    const cells={}
    for(const row of stores) (cells[Math.floor(row[3])+','+Math.floor(row[4])]??=[]).push(row)
    zipPlaces=places;storeGrid=cells
  })().catch(e=>{loading=null;throw e})
  await loading
}
async function route(req) {
  const u=new URL(req.url)
  const path=u.pathname.replace(/^.*\/inventory(?=\/)/,'')
  if(req.method==='OPTIONS')return new Response(null,{status:204})
  if(req.method==='GET'){
    if(path==='/stock/area'||path==='/stock/store'){
      if(path.endsWith('/area')||u.searchParams.has('zip')) await directory()
      return path.endsWith('/area')?area(bucket,u):shopHistory(bucket,u)
    }
    if(path==='/feed/stock.json'){
      const data=await getJSON(bucket,'stock.json')
      for(const s of data.stores) for(const i of s.items) if(i.state)delete i.state.samples
      return json(data)
    }
    if(path==='/stock/key')return json({key:(await vapidKeys(bucket)).publicKey})
  }
  if(req.method==='POST'){
    if(path==='/stock/favorites'){
      const bytes=await req.arrayBuffer()
      if(bytes.byteLength>2048)return error(400,'Invalid request')
      const headers=new Headers(req.headers)
      headers.set('content-length',String(bytes.byteLength))
      return subscription(new Request(u.origin+path,{method:'POST',headers,body:bytes}),bucket)
    }
    if(path==='/stock/tick'||path==='/stock/sync'){
      const token=req.headers.get('x-cron')
      if(!token || token!==(await bucket.get('private/cron')).text())return error(403,'Scheduler only')
      return path.endsWith('sync')?syncStock(bucket):tickShops(bucket)
    }
  }
  return error(404,'Not found')
}
Deno.serve(async req=>{
  let r
  try{r=await route(req)}catch(e){console.error('Inventory error',e.message);r=error(503,'Inventory temporarily unavailable')}
  r.headers.set('Access-Control-Allow-Origin','https://nicdeleon00.github.io')
  r.headers.set('Access-Control-Allow-Methods','GET, POST, OPTIONS')
  r.headers.set('Access-Control-Allow-Headers','authorization,content-type,apikey')
  r.headers.set('Access-Control-Max-Age','86400')
  return r
})
