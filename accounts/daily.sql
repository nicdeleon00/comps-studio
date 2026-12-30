-- Run after the GitHub Pages values feed is published and pg_net/pg_cron are enabled.
-- The requested paths are identical for every member and reveal no private identifiers.
create table studio.price_requests (
 shard int primary key check(shard between 0 and 15),
 request_id bigint not null, requested timestamptz not null default now()
);
alter table studio.price_requests enable row level security;
revoke all on studio.price_requests from public,anon,authenticated;
create function studio.collect_prices() returns void language plpgsql security invoker set search_path='' as $$
begin
 insert into studio.price_requests(shard,request_id)
 select n,net.http_get(url:='https://nicdeleon00.github.io/comps-studio/feed/values-'||n||'.json?day='||(now() at time zone 'UTC')::date,timeout_milliseconds:=30000)
 from generate_series(0,15) n
 on conflict(shard) do update set request_id=excluded.request_id,requested=now();
end $$;

create function studio.daily_values() returns integer language plpgsql security invoker set search_path='' as $$
declare
 r record; payload jsonb; version text; expected int; total int:=0; prices jsonb[]; changed int;
begin
 for r in select q.shard,h.content from studio.price_requests q join net._http_response h on h.id=q.request_id
   where h.status_code=200 and q.requested>now()-interval '20 minutes' order by q.shard loop
   payload:=r.content::jsonb;
   if r.shard=0 then version:=payload->>'release';expected:=(payload->>'products')::int; end if;
   if version is null or payload->>'release' is distinct from version or (payload->>'index')::int is distinct from r.shard
     or coalesce((payload->>'updatedAt')::bigint,0) < extract(epoch from now()-interval '32 hours')*1000
     or jsonb_typeof(payload->'items') is distinct from 'object' then raise exception 'Invalid or mixed market release';end if;
   prices:=array_append(prices,payload->'items');
   total:=total+(select count(*) from jsonb_object_keys(payload->'items'));
 end loop;
 if cardinality(prices) is distinct from 16 or total is distinct from expected or total<50000 then raise exception 'Incomplete pricing feed';end if;
 perform pg_advisory_xact_lock(750326);
 with costs as (
   select m.id,lot->>'condition' as kind,(lot->>'count')::int as qty,
      case when lot->>'condition'='Graded' then
          case when lot->>'value' ~ '^[0-9]{1,9}$' then (lot->>'value')::bigint end
        else (prices[1+((lot->>'product')::int%16)] #>> array[lot->>'product',lot->>'variant',lot->>'condition'])::bigint end as cents
   from studio.members m cross join lateral jsonb_array_elements(m.book->'lots') lot
 ), sums as (
   select id,coalesce(sum(cents*qty) filter(where kind not in ('Graded','Sealed')),0) as raw,
     coalesce(sum(cents*qty) filter(where kind='Graded'),0) as graded,
     coalesce(sum(cents*qty) filter(where kind='Sealed'),0) as sealed,
     coalesce(sum(qty) filter(where cents is null),0) as missing
   from costs group by id
 )
 insert into studio.valuations(member,day,raw,graded,sealed,missing)
 select m.id,(now() at time zone 'UTC')::date,coalesce(s.raw,0),coalesce(s.graded,0),coalesce(s.sealed,0),coalesce(s.missing,0)
 from studio.members m left join sums s on s.id=m.id
 where s.id is not null or exists(select 1 from studio.valuations old where old.member=m.id)
 on conflict(member,day) do update set raw=excluded.raw,graded=excluded.graded,sealed=excluded.sealed,missing=excluded.missing;
 get diagnostics changed=row_count;
 return changed;
end $$;
revoke all on function studio.daily_values(),studio.collect_prices() from public,anon,authenticated;
select cron.schedule('comps-prices-fetch','22 21,23 * * *','select studio.collect_prices()');
select cron.schedule('comps-library-close','25 21,23 * * *','select studio.daily_values()');
