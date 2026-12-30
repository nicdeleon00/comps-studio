import { PGlite } from '@electric-sql/pglite'
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
const db=new PGlite()
try{
 await db.exec(`create role anon;create role authenticated;create schema auth;
 create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz);
 create function auth.uid() returns uuid language sql as $$ select current_setting('request.jwt.claim.sub',true)::uuid $$;
 create schema net;create table net._http_response(id bigint,content text,status_code int);`)
 await db.exec(readFileSync('accounts/studio.sql','utf8'))
 await db.exec(readFileSync('accounts/daily.sql','utf8').split('select cron.schedule')[0])
 const rows=[]
 for(let i=0;i<16;i++){
 const raw=readFileSync((process.argv[2]||'dist/feed/')+'values-'+i+'.json','utf8')
 const chunk=JSON.parse(raw)
 rows.push(chunk)
 await db.query('insert into net._http_response values ($1,$2,200)',[i,raw])
 await db.query('insert into studio.price_requests(shard,request_id) values($1::int,$1::int)',[i])
 }
 const book={lots:[{product:517045,condition:'NM',variant:'holofoil',count:2},{product:517045,condition:'Graded',value:2300,count:1},{product:1,condition:'LP',variant:'test',count:3}]}
 const user='aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'
 await db.query('insert into auth.users(id) values($1)',[user])
 await db.query('insert into studio.members(id,book) values($1,$2)',[user,book])
 await db.query('select studio.daily_values()')
 const v=(await db.query('select * from studio.valuations')).rows[0]
 assert.equal(v.raw,2*rows[517045%16].items['517045'].holofoil.NM)
 assert.equal(v.graded,2300);assert.equal(v.missing,3)
 await db.query('update net._http_response set status_code=500 where id=4')
 await assert.rejects(db.query('select studio.daily_values()'),/Incomplete/)
 console.log('Verified real price shards, missing copies, grading and incomplete-feed rollback')
}finally{await db.close()}
