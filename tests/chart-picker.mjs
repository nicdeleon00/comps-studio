import {chromium} from 'playwright-core'
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
const live=process.argv.includes('--live')
const b=await chromium.launch({executablePath:process.env.CHROME_PATH})
try{
 const p=await b.newPage({viewport:{width:390,height:844},colorScheme:'dark'})
 const root=live?'https://nicdeleon00.github.io/comps-studio/':'http://localhost/'
 const cards=JSON.parse(readFileSync('public/feed/index.json')).cards
 const errors=[]
 p.on('pageerror',e=>errors.push(e.message))
 p.setDefaultTimeout(16000)
 const lots=cards.filter(c=>c[0]!==502549&&c[6].length).slice(0,2400).map(([product,,,,,,v],i)=>({product,id:'demo'+i,binder:'Main',count:1,condition:'NM',grade:'',variant:v[0][0],added:Date.now()-i}))
 lots.push({...lots[0],id:'t',product:502549,variant:'holofoil',binder:'Grail',added:1})
 lots.push({...lots[0],id:'u',product:517045,variant:'holofoil',binder:'Grail',added:2})
 await p.addInitScript(({lots,live})=>localStorage.setItem(live?'comps.studio.pages.1':'comps.studio.1',JSON.stringify({version:1,lots,sales:[],watch:{}})),{lots,live})
 if(!live)await p.route('**/*',r=>{
   const u=new URL(r.request().url())
   if(u.hostname==='localhost')return r.fulfill({path:'dist/'+(u.pathname.slice(1)||'index.html')})
   if(u.hostname==='price.cardz.game')return r.fulfill({json:{id:'c3f131eaca478f83a',historyDaily:[{priceStatus:'ready',at:'2026-12-10',priceUsd:355},{priceStatus:'ready',at:'2026-12-11',priceUsd:380}]},headers:{'access-control-allow-origin':'*'}})
   return r.abort()
 })
 await p.goto(root+'#collection',{waitUntil:'domcontentloaded'})
 const panel=p.locator('.historyPanel:not(.portfolio)')
 const open=panel.locator('.holdingPicker > button')
 await open.click()
 assert.equal(await panel.locator('select').count(),0)
 assert.equal(await panel.getByRole('option').count(),8)
 const q=panel.getByRole('combobox')
 await q.fill('xyznotamatch')
 await panel.getByText('No match in these holdings').waitFor()
 await q.press('Escape')
 await open.click()
 await q.fill('Grail')
 if(live){
   await panel.evaluate(e=>e.scrollIntoView({block:'start'}))
   await p.waitForTimeout(400)
   await p.screenshot({path:'.work/price-picker.png'})
 }
 assert.equal(await panel.getByRole('option').count(),2)
 await q.press('ArrowDown')
 await q.press('Enter')
 assert.match(await open.innerText(),/Squirtle/i)
 await open.click()
 await q.fill('squirtle 170/165 MEW')
 await panel.getByRole('option').first().click()
 assert.match(await open.innerText(),/170\/165/)
 assert(await panel.getByText('PSA 9',{exact:true}).locator('..').isDisabled())
 await panel.getByText('PSA 10',{exact:true}).click()
 await panel.getByText('All',{exact:true}).click()
 await panel.locator('svg[role=slider]').waitFor()
 console.log('Daily observations',await panel.locator('svg[role=slider]').getAttribute('aria-valuemax'))
 await panel.getByText(/Set benchmark/).first().waitFor()
 for(const width of [320,390,768,1440]){
  await p.setViewportSize({width,height:850})
  assert(await p.evaluate(()=>document.body.scrollWidth<=innerWidth),'overflow '+width)
 }
 await open.click()
 await q.fill('Grail')
 await panel.getByRole('option').first().click()
 await panel.getByText('PSA 9',{exact:true}).click()
 assert.deepEqual(errors,[])
 console.log('2,402 holdings, 8-result cap, input, keyboard, no results, mixed grades, chart history and layouts passed')
}finally{await b.close()}
