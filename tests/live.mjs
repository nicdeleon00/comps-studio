import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH })
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 1050 } })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  const origin = 'https://comps-studio.keenwave262144.chatgpt.site'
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
  await page.route('**/feed/**', (r) => r.abort())
  await page.reload({ waitUntil: 'domcontentloaded' })
  await page.getByText(/Showing saved prices/).waitFor()
  await page.getByText('View card', { exact: true }).waitFor()
  assert.deepEqual(errors, [])
  console.log('Public site, comparison API, six layouts, and feed outage passed')
} finally {
  await browser.close()
}
