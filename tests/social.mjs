// Isolated browser integration with synthetic identity and the actual PostgreSQL functions.
import assert from 'node:assert/strict'
import { PGlite } from '@electric-sql/pglite'
import { chromium } from 'playwright-core'
import { readFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
const db = new PGlite()
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH })
const users = [randomUUID(), randomUUID()]
const errors = []
try {
  await db.exec(`create role anon; create role authenticated;create schema auth;
 create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz);
 create function auth.uid() returns uuid language sql as $$ select current_setting('request.jwt.claim.sub',true)::uuid $$;`)
  await db.exec(readFileSync('accounts/studio.sql', 'utf8'))
  for (const id of users)
    await db.query('insert into auth.users(id,email_confirmed_at) values($1,now())', [id])
  await db.exec('set role authenticated')
  const state = (id, action = 'read', args = {}) =>
    db.transaction(async (tx) => {
      await tx.query("select set_config('request.jwt.claim.sub',$1,true)", [id])
      return (await tx.query('select public.studio_run($1,$2) as s', [action, args])).rows[0].s
    })
  async function session(n) {
    const page = await browser.newPage({ viewport: { width: n ? 960 : 393, height: 852 } })
    page.setDefaultTimeout(8000)
    page.on('pageerror', (e) => errors.push(e.message))
    await page.route('**/*', async (r) => {
      const req = r.request(),
        url = new URL(req.url())
      if (url.hostname === 'localhost')
        return r.fulfill({
          path:
            (process.env.STUDIO_EMAIL_TEST ? '.work/mail' : 'dist') +
            (url.pathname === '/' ? '/index.html' : url.pathname),
        })
      if (!url.hostname.endsWith('.supabase.co')) return r.abort()
      const reply = (json, status = 200) =>
        r.fulfill({
          json,
          status,
          headers: {
            'access-control-allow-origin': '*',
            'access-control-allow-headers': '*',
            'access-control-allow-methods': 'GET,POST,PUT,OPTIONS',
          },
        })
      if (req.method() === 'OPTIONS') return reply({})
      if (url.pathname === '/auth/v1/recover') return reply({})
      if (url.pathname === '/auth/v1/verify') {
        const { email, token, type } = req.postDataJSON()
        assert.equal(type, 'recovery')
        return token === '987654'
          ? reply({ user: { email }, access_token: 'test-only' })
          : reply({ message: 'Expired code' }, 403)
      }
      if (url.pathname === '/auth/v1/user') {
        assert.equal(req.method(), 'PUT')
        assert.equal(req.headers().authorization, 'Bearer test-only')
        return reply({})
      }
      if (url.pathname === '/auth/v1/token')
        return reply({
          user: { id: users[n], email: 'demo' + n + '@example.invalid' },
          access_token: users[n],
          refresh_token: 'mock',
          expires_at: Date.now() / 1000 + 3600,
        })
      if (url.pathname === '/auth/v1/logout') return r.fulfill({ status: 204 })
      assert.equal(req.headers().authorization, 'Bearer ' + users[n])
      const { action, args } = req.postDataJSON()
      try {
        return await reply(await state(users[n], action, args))
      } catch (e) {
        return reply({ message: e.message }, 400)
      }
    })
    await page.goto('http://localhost/')
    await page.getByTitle('Settings').click()
    await page.getByText('Collector sign-in').click()
    if (process.env.STUDIO_EMAIL_TEST && n === 0) {
      await page.getByText('Forgot password?').click()
      await page.getByLabel('Email address').fill('demo0@example.invalid')
      await page.getByText('Send code').click()
      await page.getByLabel('One-time code').fill('111111')
      await page.getByLabel('New password').fill('example-only-test')
      await page.getByText('Change password').click()
      await page.getByText(/Check the code/).waitFor()
      await page.getByLabel('One-time code').fill('987654')
      await page.getByText('Change password').click()
      await page.getByText(/Password changed/).waitFor()
      await page.getByText('Return to sign-in').click()
      console.log('Simulated recovery, expired code and password update passed')
    }
    await page.getByLabel('Email').fill('demo' + n + '@example.invalid')
    await page.getByLabel('Password').fill('not-a-credential')
    await page.getByRole('button', { name: 'Sign in', exact: true }).click()
    await page.locator('.codeSlip').waitFor()
    return page
  }
  const [a, b] = await Promise.all([session(0), session(1)])
  const refresh = async (p) => {
    await p.getByTitle('Sync now').click()
    await p.getByText(/Connected/).waitFor()
  }
  const btn = (p, name) => p.getByRole('button', { name, exact: true })
  const sync = async (p) => {
    await p.getByText(/Connected/).waitFor()
    assert(await p.locator('.members').evaluate((e) => e.scrollWidth <= e.clientWidth + 1))
  }
  const code = await a.locator('.codeSlip button').innerText()
  await b.getByLabel('Friend code').fill(code.trim())
  await btn(b, 'Add friend').click()
  await b.getByText('Request sent').waitFor()
  await refresh(a)
  await btn(a, 'Accept friend').click()
  await a.getByText(/Browse 0 entries/).waitFor()
  for (const [i, p] of [a, b].entries()) {
    await p.getByTitle('Close', { exact: true }).click()
    await p.locator('.chase .tile').nth(i).click()
    await btn(p, 'Add to collection').click()
    await p.getByLabel('Quantity').fill('2')
    await p.locator('dialog[open]').last().getByRole('button', { name: 'Add to collection' }).click()
    await p.getByTitle('Close', { exact: true }).click()
    await p.getByTitle('Settings').click()
    await btn(p, 'Friends & account').click()
    await sync(p)
    await p.getByLabel('Main', { exact: true }).click()
    await p.locator('.shareBox input:checked').waitFor()
    await sync(p)
  }
  await refresh(a)
  await a.getByText(/Browse 1 entries/).click()
  await a.locator('.pickSwap').first().click()
  await a.getByLabel('Offer a card').selectOption({ index: 1 })
  await btn(a, 'Send offer').click()
  await a.getByText(/· proposed/).waitFor()
  await refresh(b)
  await btn(b, 'Accept').click()
  await refresh(a)
  for (const p of [a, b]) {
    p.once('dialog', (d) => d.accept())
    await btn(p, 'Confirm exchange').click()
    await sync(p)
  }
  await b.getByText(/· completed/).waitFor()
  await refresh(a)
  await a.getByText(/· completed/).waitFor()
  const snapshots = await Promise.all(users.map((id) => state(id)))
  for (const s of snapshots) {
    assert.equal(s.book.lots.length, 2)
    assert.equal(s.book.lots[0].binder, 'Trades')
  }
  await btn(b, 'Sign out').click()
  await b.getByLabel('Email').waitFor()
  assert.equal(await b.evaluate(() => sessionStorage.getItem('studio.session.1')), null)
  assert.deepEqual(errors, [])
  console.log('Two browsers: privacy, sharing, offers, exchange, sign-out passed')
} finally {
  await browser.close()
  await db.close()
}
