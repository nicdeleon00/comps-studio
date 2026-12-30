import {chromium} from 'playwright-core'
import assert from 'node:assert/strict'
import {gunzipSync} from 'node:zlib'
const root='https://nicdeleon00.github.io/comps-studio/'
const browser=await chromium.launch({executablePath:process.env.CHROME_PATH})
try {
  const page=await browser.newPage({viewport:{width:390,height:844}})
  page.setDefaultTimeout(25000)
  page.on('pageerror',console.error)
  if (process.argv.includes('--stage')) {
    await page.route(root+'**', route => {
      const path = new URL(route.request().url()).pathname.slice('/comps-studio/'.length)
      return route.fulfill({path:'dist/'+(path || 'index.html')})
    })
  }
  const get=async path=>{
    const r=await page.request.get(root+path)
    assert(r.ok(),path+' '+r.status())
    return r
  }
  const status=await (await get('feed/status.json')).json()
  const state=JSON.parse(gunzipSync(await (await get('feed/market.gz')).body()))
  assert.equal(status.release,state.release)
  assert(Object.keys(state.history).length>10000)
  console.log('GitHub market verified',status.release,status.products)
  await page.goto(root+'#stock',{waitUntil:'domcontentloaded'})
  await page.locator('.storeLink').first().click()
  await page.locator('.stockLine').waitFor()
  await page.route('https://fnjndkycbkfbzosqqswa.supabase.co/functions/v1/inventory/**',r=>r.abort())
  const counts=page.waitForResponse(r=>r.url().includes('/studio_dg_counts?') && r.ok())
  await page.goto(root+'#stock')
  await page.reload({waitUntil:'domcontentloaded'})
  await page.locator('.storeLink').first().click()
  await page.locator('.stockLine').waitFor()
  await counts
  await page.getByText(/Backup feed/).first().waitFor()
  await page.locator('.accountAccess').click()
  await page.getByLabel('Email',{exact:true}).waitFor()
  assert.equal(await page.locator('input[type=password]').count(),1)
  console.log('Stock, backup store charts and native sign-in form passed')
} finally {await browser.close()}
