import {rates,format,weights,partial} from '../web/planner.ts'
import {readFile,writeFile} from 'node:fs/promises'
const base=process.argv[2]||'public/feed/'
const feed=async key=>JSON.parse(await readFile(base+key+'.json','utf8'))
const guide=await feed('guide')
guide.slots=Object.fromEntries(Object.keys(rates).map(id=>[id,weights(id)]))
guide.partial=Object.keys(rates).filter(partial)
guide.extraPacks={}
for(const [id,name,,setID] of (await feed('sealed')).items){
 const f=format({id,name,setID,type:'sealed'})
 if(f&&!guide.packs[id])guide.extraPacks[id]=f
}
await writeFile(base+'guide.json',JSON.stringify(guide,null,base.startsWith('public')?2:0))
