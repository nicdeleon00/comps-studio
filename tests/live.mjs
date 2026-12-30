import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH })
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 1050 } })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  const origin = 'https://nicdeleon00.github.io/comps-studio'
  const feed = async (path, release = '') => {
    const response = await page.request.get(origin + '/feed/' + path + '.json?release=' + release)
    assert.equal(response.status(), 200, path)
    return response.json()
  }
  const status = await feed('status')
  const board = await feed('board', status.release)
  assert.equal(new Set(board.movers).size, 12)
  for (const id of [board.en[0], board.ja[0], board.sealed[0], ...board.movers.slice(0, 2)]) {
    const series = (await feed('history/' + (id % 256), status.release))[id]
    assert(series, 'Missing history for ' + id)
    if (board.movers.includes(id)) assert.deepEqual(series, board.history[id])
    assert(Object.values(series).some((line) => line.at(-1)?.[1] > 0))
  }
  console.log('Verified history and movers for release', status.release)
  await page.goto(origin + '/', { waitUntil: 'domcontentloaded' })
  await page.waitForSelector('.heroCard img')
  await page.evaluate(() => document.fonts.ready)
  await page.waitForTimeout(1700)
  await page.screenshot({ path: 'docs/previews/live.png' })
  await page.getByText('View card', { exact: true }).click()
  await page.locator('.priceRange').waitFor()
  await page.getByLabel('Inspect artwork').click()
  await page.locator('.sleeve').hover({ position: { x: 120, y: 80 } })
  await page.locator('.turnCard.lit').waitFor()
  await page.waitForTimeout(400)
  await page.screenshot({ path: 'docs/previews/inspection.png' })
  await page.keyboard.press('Escape')
  await page.getByText('Compare Open TCG prices').click()
  await page.getByText(/Holofoil · Market/).waitFor()
  await page.getByTitle('Close').click()
  for (const width of [320, 375, 393, 768, 1024, 1280]) {
    await page.setViewportSize({ width, height: 856 })
    assert(await page.evaluate(() => document.body.scrollWidth <= innerWidth), 'Overflow at ' + width)
  }
  const stock = await feed('stock')
  assert(stock.stores.some((s) => s.zip === '76134'))
  assert(stock.stores.every((s) => s.items.every((i) => !i.state?.samples)))
  await page.context().grantPermissions(['geolocation'], { origin: new URL(origin).origin })
  await page.context().setGeolocation({ latitude: 32.96, longitude: -96.8385 })
  await page.locator('a.nearby[href="#stock"]').click()
  await page.getByText('Near me', { exact: true }).click()
  await page.getByText('Reset to 76134', { exact: true }).waitFor()
  await page.locator('.shops article .meta').filter({hasText:/75\d{3} .* mi away/}).first().waitFor()
  assert.equal(page.url(), origin + '/#stock')
  assert.equal(await page.locator('.shops article .meta').filter({hasText:'#4483'}).count(), 0)
  await page.getByText('Reset to 76134', {exact:true}).click()
  await page.locator('.shops article h3').filter({hasText:/Sycamore/}).first().waitFor()
  await page.locator('.storeLink').first().click()
  await page.locator('.stockLine').waitFor()
  await page.getByLabel('Product', { exact: true }).selectOption({ index: 1 })
  await page.getByRole('button', { name: '← Local stock' }).click()
  const area = async (miles) =>
    (await page.request.get('https://fnjndkycbkfbzosqqswa.supabase.co/functions/v1/inventory/stock/area?zip=75001&miles=' + miles)).json()
  const small = await area(10),
    large = await area(25)
  assert(small.stores.length && large.stores.length > small.stores.length)
  assert(small.stores.every((s) => s.distance <= 10))
  assert(large.stores.every((s) => s.distance <= 25))
  await page.getByText('Restocks', { exact: true }).click()
  assert.equal(await page.locator('.reading:not([data-status="Likely restock"])').count(), 0)
  await page.locator('nav a[href="#discover"]').click()
  await page.locator('.heroCard img').waitFor()
  await page.route('**/feed/**', (r) => r.abort())
  await page.reload({ waitUntil: 'domcontentloaded' })
  await page.getByText(/Showing saved prices/).waitFor()
  await page.getByText('View card', { exact: true }).waitFor()
  assert.deepEqual(errors, [])
  console.log('Public site, comparison API, six layouts, and feed outage passed')
} finally {
  await browser.close()
}
