import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'
import { randomUUID } from 'node:crypto'

test('Private libraries and the complete trade lifecycle on disposable PostgreSQL', async () => {
  const db = new PGlite()
  try {
    await db.exec(`create role anon; create role authenticated;
 create schema auth; create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz);
 create function auth.uid() returns uuid language sql as $$ select current_setting('request.jwt.claim.sub',true)::uuid $$;`)
    await db.exec(readFileSync('accounts/studio.sql', 'utf8'))
    assert.equal(
      (await db.exec(readFileSync('accounts/check.sql', 'utf8'))).at(-2).rows[0].result,
      'All account and trade checks passed',
    )
    assert.equal((await db.query('select * from studio.members')).rows.length, 0)
    const users = Array.from({ length: 11 }, () => randomUUID())
    for (const id of users)
      await db.query('insert into auth.users(id,email_confirmed_at) values($1,now())', [id])
    await db.exec('set role anon')
    await assert.rejects(db.query("select public.studio_run('read')"), /permission denied/)
    await db.exec('set role authenticated')
    await assert.rejects(db.query('select * from studio.members'), /permission denied/)
    const enter = (id) =>
      db.transaction(async (tx) => {
        await tx.query("select set_config('request.jwt.claim.sub',$1,true)", [id])
        return (await tx.query("select public.studio_run('read') as member")).rows[0].member.code
      })
    const codes = await Promise.all(users.slice(0, 9).map(enter))
    const last = await Promise.allSettled(users.slice(9).map(enter))
    assert.equal(last.filter((x) => x.status === 'fulfilled').length, 1)
    assert.match(last.find((x) => x.status === 'rejected').reason.message, /ten places/)
    const all = await Promise.all(users.slice(0, 10).map(enter))
    assert.equal(new Set(all).size, 10)
    assert.deepEqual(all.slice(0, 9), codes)
  } finally {
    await db.close()
  }
})
