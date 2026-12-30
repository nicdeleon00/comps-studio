-- Run once on the Comps Studio database. Only public store counts are exposed.
create extension if not exists pg_net with schema extensions;
create extension if not exists pg_cron;
create schema if not exists stock_jobs;
revoke all on schema stock_jobs from public,anon,authenticated;
create table stock_jobs.requests (
 id bigint primary key, store int not null, upc text not null, sent timestamptz not null default now()
);
alter table stock_jobs.requests enable row level security;
create table public.studio_dg_counts (
 id int primary key check (id=1), at_ms bigint not null, counts jsonb not null
);
alter table public.studio_dg_counts enable row level security;
revoke all on public.studio_dg_counts from public,anon,authenticated;
grant select on public.studio_dg_counts to anon,authenticated;
create policy read_inventory on public.studio_dg_counts for select to anon,authenticated using (true);
create function stock_jobs.collect(n int) returns void language plpgsql security invoker set search_path='' as $$
declare
 s int := (array[4483,1379,12479,4009,4295,17681,10027])[n+1];
 u text;
begin
 if s is null then raise exception 'Invalid store'; end if;
 delete from stock_jobs.requests where sent < now()-interval '24 hours';
 foreach u in array array['196214126503','820650853319','820650809859','196214134515','196214156999','728192507076','728192558375','728192507083'] loop
   insert into stock_jobs.requests(id,store,upc)
   values(net.http_get(url:='https://www.dollargeneral.com/bin/omni/pickup/product/detail?store='||s||'&upc='||u,timeout_milliseconds:=18000),s,u);
 end loop;
end $$;
create or replace function stock_jobs.dispatch(task text) returns bigint language plpgsql security invoker set search_path='' as $$
declare id bigint;
begin
 if task not in ('sync','tick') then raise exception 'Unsupported job'; end if;
 select net.http_post(url:='https://fnjndkycbkfbzosqqswa.supabase.co/functions/v1/inventory/stock/'||task,
 headers:=jsonb_build_object('x-cron',value),body:='{}'::jsonb,timeout_milliseconds:=45000) into id
 from public.studio_objects where key='private/cron';
 if id is null then raise exception 'Missing inventory scheduler'; end if;
 return id;
end $$;
create or replace function stock_jobs.publish() returns void language plpgsql security invoker set search_path='' as $$
declare
 r record; p jsonb; results jsonb := '{}'; t bigint:=0; k text;
begin
 for r in select a.*,b.content from stock_jobs.requests a join net._http_response b on a.id=b.id
   where a.sent>now()-interval '12 minutes' and b.status_code=200 order by a.sent loop
   begin p:=r.content::jsonb; exception when invalid_text_representation then continue; end;
   if p->>'upc'=r.upc and p->>'description' ~* 'pok.mon' and jsonb_typeof(p->'availableStockStore')='number'
      and (p->>'availableStockStore') ~ '^[0-9]{1,4}$' then
     k:=r.store||':'||r.upc;
     results:=results||jsonb_build_object(k,p->'availableStockStore');
     t:=greatest(t,floor(extract(epoch from date_trunc('minute',r.sent))*1000)::bigint);
   end if;
 end loop;
 if (select count(*) from jsonb_object_keys(results))<40 then raise exception 'Insufficient inventory coverage'; end if;
 insert into public.studio_dg_counts values(1,t,results)
 on conflict(id) do update set at_ms=excluded.at_ms,counts=excluded.counts where studio_dg_counts.at_ms<excluded.at_ms;
 perform stock_jobs.dispatch('sync');
end $$;
revoke all on all functions in schema stock_jobs from public,anon,authenticated;
select cron.schedule('studio-dg-collect','1-7,31-37 * * * *',$job$select stock_jobs.collect(extract(minute from now() at time zone 'UTC')::int % 30 - 1)$job$);
select cron.schedule('studio-dg-publish','8,10,38,40 * * * *',$job$select stock_jobs.publish()$job$);
select cron.schedule('studio-dg-nearby','*/4 * * * *',$job$select stock_jobs.dispatch('tick')$job$);
select cron.schedule('studio-dg-clean','19 5 * * *',$job$
delete from public.studio_objects s where (key like 'lease/%' or key like 'tracked/%') and touched < now()-interval '8 days';
delete from public.studio_objects s where key like 'shops/%' and touched < now()-interval '31 days'
and not exists(select 1 from public.studio_objects p where p.key like 'favorites/%' and (p.value::jsonb->'saved') ? split_part(s.key,'/',2));
$job$);
