import {chromium} from 'playwright-core'
import assert from 'node:assert/strict'
const b=await chromium.launch({executablePath:process.env.CHROME_PATH})
const live=process.argv.includes('--live')
try{
const p=await b.newPage({viewport:{width:390,height:844}})
const errors=[]
p.on('pageerror',e=>errors.push(e.message))
p.setDefaultTimeout(15000)
p.on('request',r=>{if(r.url().includes('chatgpt.site'))errors.push(r.url())})
if(!live)await p.route('**/*',r=>new URL(r.request().url()).hostname==='localhost'?r.fulfill({path:'dist/'+(new URL(r.request().url()).pathname.slice(1)||'index.html')}):r.abort())
await p.goto((live?'https://nicdeleon00.github.io/comps-studio/':'http://localhost/')+'#lab/packs',{waitUntil:'domcontentloaded'})
const check=async name=>{
 await p.evaluate(()=>document.fonts.ready)
 for(const width of [320,375,390,768,801,820,960,1024,1180,1280,1360,1440]){
  await p.setViewportSize({width,height:860})
  const overflow=await p.evaluate(()=>Math.max(document.body.scrollWidth-innerWidth,...[...document.querySelectorAll('header a,header button')].map(e=>e.getBoundingClientRect().right-innerWidth)))
  if(overflow>0)errors.push([name,width,overflow])
  if(live && width===390)await p.screenshot({path:'.work/'+name+'.png'})
 }
}
await p.locator('.labHero').waitFor()
await check('packs')
await p.getByText('MSRP',{exact:true}).click()
await p.getByText('Finish a set',{exact:true}).click()
await p.getByText('Choose a set').waitFor()
await p.getByLabel('Find a set').fill('Surging Sparks')
await p.locator('.labSingle').first().click()
await p.getByLabel('Box or pack price ($)').fill('0.01')
assert.equal(await p.getByText('151 product details ↗').count(),0)
await p.locator('.labDecision').filter({hasText:'Your offer'}).waitFor()
await check('finish')
await p.getByText('Grade cards',{exact:true}).click()
await p.locator('.gradeRow').first().click()
await p.getByLabel('Gem rate (%)').fill('100')
await p.getByText(/Enter raw, PSA/).waitFor()
await p.getByLabel('Below 9 chance (%)').fill('0')
await p.getByText(/If PSA 10/).waitFor()
await check('grade')
assert.deepEqual(errors,[])
console.log('Pack rankings, custom offer, grade probabilities, small and large layouts passed')
}finally{await b.close()}
