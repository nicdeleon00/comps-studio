-- Install once on the dedicated Studio database. Clients have no table grants.
create schema studio;
revoke all on schema studio from public, anon, authenticated;
create table studio.members(
 id uuid primary key references auth.users on delete cascade,
 code text unique not null default upper(substr(replace(gen_random_uuid()::text,'-',''),1,12)),
 rev bigint not null default 0,
 book jsonb not null default '{"version":1,"lots":[],"watch":{},"sales":[]}',
 last_write uuid,
 shared text[] not null default '{}'
);
create table studio.links(
 sender uuid references studio.members on delete cascade,
 receiver uuid references studio.members on delete cascade,
 approved boolean not null default false,
 check(sender<>receiver), primary key(sender,receiver)
);
create unique index pair_once on studio.links(least(sender,receiver),greatest(sender,receiver));
create table studio.offers(
 id uuid primary key default gen_random_uuid(),
 sender uuid not null references studio.members on delete cascade,
 receiver uuid not null references studio.members on delete cascade,
 give jsonb not null, take jsonb not null,
 stage text not null default 'proposed' check(stage in ('proposed','accepted','completed','cancelled')),
 sent boolean not null default false, received boolean not null default false,
 created timestamptz not null default now()
);
alter table studio.members enable row level security;
alter table studio.links enable row level security;
alter table studio.offers enable row level security;
create function studio.card(x jsonb) returns jsonb language sql immutable set search_path='' as $$
 select jsonb_build_object('id',x->'id','product',x->'product','condition',x->'condition',
 'variant',x->'variant','grade',x->'grade','binder',x->'binder')
$$;
create function studio.visible(who uuid) returns setof jsonb language sql stable set search_path='' as $$
 select studio.card(x) from studio.members m, jsonb_array_elements(m.book->'lots') x
 where m.id=who and x->>'binder'=any(m.shared)
$$;
create function studio.exchange(source jsonb,outgoing jsonb,incoming jsonb) returns jsonb
language plpgsql set search_path='' as $$
declare lot jsonb; rest jsonb; incoming_lot jsonb;
begin
 select x into strict lot from jsonb_array_elements(source->'lots') x where studio.card(x)=outgoing;
 select coalesce(jsonb_agg(x order by pos),'[]') into rest
 from jsonb_array_elements(source->'lots') with ordinality a(x,pos) where x->>'id'<>lot->>'id';
 if (lot->>'count')::int>1 then
   rest:=jsonb_build_array(lot||jsonb_build_object('count',(lot->>'count')::int-1))||rest;
 end if;
 incoming_lot:= incoming||jsonb_build_object('id',gen_random_uuid(),'binder','Trades','count',1,
 'added',floor(extract(epoch from now())*1000)::bigint);
 return jsonb_set(source,'{lots}',jsonb_build_array(incoming_lot)||rest);
end $$;

alter table studio.offers add column giving jsonb, add column receiving jsonb;
create table studio.valuations(
 member uuid not null references studio.members on delete cascade,
 day date not null, raw bigint not null,graded bigint not null,sealed bigint not null,missing bigint not null,
 primary key(member,day)
);
alter table studio.valuations enable row level security;
revoke all on studio.valuations from public,authenticated,anon;

create function studio.bundle(who uuid,ids jsonb) returns jsonb
language plpgsql stable set search_path='' as $$
declare cards jsonb;
begin
 if jsonb_typeof(ids) is distinct from 'array' or jsonb_array_length(ids) not between 1 and 20
 then raise exception 'Choose 1 to 20 holdings';end if;
 if (select count(distinct id) from jsonb_array_elements_text(ids) v(id))<>jsonb_array_length(ids)
 then raise exception 'Duplicate selection';end if;
 select jsonb_agg(c order by pos) into cards from jsonb_array_elements_text(ids) with ordinality k(id,pos)
 join studio.visible(who) c on c->>'id'=k.id;
 if jsonb_array_length(cards) is distinct from jsonb_array_length(ids)
 then raise exception 'Card no longer shared';end if;
 return cards;
end $$;

create function studio.swap_many(source jsonb,outgoing jsonb,incoming jsonb) returns jsonb
language plpgsql set search_path='' as $$
declare rest jsonb; additions jsonb;
begin
 select coalesce(jsonb_agg(case when sent is null then lot else lot||jsonb_build_object('count',(lot->>'count')::int-1) end order by pos),'[]')
 into rest from jsonb_array_elements(source->'lots') with ordinality a(lot,pos)
 left join jsonb_array_elements(outgoing) f(sent) on studio.card(lot)=sent
 where sent is null or (lot->>'count')::int>1;
 select jsonb_agg(x||jsonb_build_object('id',gen_random_uuid(),'binder','Trades','count',1,
 'added',floor(extract(epoch from now())*1000)::bigint) order by pos)
 into additions from jsonb_array_elements(incoming) with ordinality b(x,pos);
 return jsonb_set(source,'{lots}',additions||rest);
end $$;
revoke all on function studio.bundle(uuid,jsonb),studio.swap_many(jsonb,jsonb,jsonb) from public,anon,authenticated;

create or replace function public.studio_run(action text,args jsonb default '{}') returns jsonb
language plpgsql security definer set search_path='' as $$
declare
 me uuid:=auth.uid(); peer uuid; mine studio.members; o studio.offers; offered jsonb; requested jsonb;
 data jsonb:=args->'book'; op uuid; friend_list jsonb; trades jsonb;
begin
 if me is null or not exists(select 1 from auth.users where id=me and email_confirmed_at is not null)
 then raise exception 'Verify your email first'; end if;
 if action is null or args is null or jsonb_typeof(args)<>'object' or octet_length(args::text)>4000000
 then raise exception 'Invalid request'; end if;
 -- Only ten members. Serialize changes so seat claims and both sides of a swap are atomic.
 perform pg_advisory_xact_lock(750326);
 if not exists(select 1 from studio.members where id=me) then
   if (select count(*) from studio.members)>=10 then raise exception 'All ten places are taken'; end if;
   insert into studio.members(id) values(me);
 end if;
 select * into strict mine from studio.members where id=me;
 if action='mark' then
   if mine.rev is distinct from (args->>'rev')::bigint then raise exception 'Refresh this library first';end if;
   if exists(select 1 from unnest(array['raw','graded','sealed','missing']) k where coalesce(args->>k,'') !~ '^[0-9]{1,16}$')
   then raise exception 'Invalid value'; end if;
   insert into studio.valuations(member,day,raw,graded,sealed,missing)
   values(me,(now() at time zone 'UTC')::date,(args->>'raw')::bigint,(args->>'graded')::bigint,(args->>'sealed')::bigint,(args->>'missing')::bigint)
   on conflict(member,day) do update set raw=excluded.raw,graded=excluded.graded,sealed=excluded.sealed,missing=excluded.missing;
 elsif action='save' then
   op:=(args->>'op')::uuid;
   if op is null then raise exception 'Missing change ID'; end if;
   if op is distinct from mine.last_write then
     if mine.rev is distinct from (args->>'rev')::bigint then raise exception 'Version conflict'; end if;
     if data is null or (data->'version') is distinct from '1'::jsonb or
        jsonb_typeof(data->'lots') is distinct from 'array' or
        jsonb_typeof(data->'sales') is distinct from 'array' or
        jsonb_typeof(data->'watch') is distinct from 'object' then raise exception 'Invalid library'; end if;
     if exists(select from jsonb_array_elements(data->'lots') x where
       jsonb_typeof(x->'id') is distinct from 'string' or length(x->>'id') not between 1 and 80 or
       jsonb_typeof(x->'product') is distinct from 'number' or (x->>'product')::int<1 or
       jsonb_typeof(x->'count') is distinct from 'number' or (x->>'count')::int not between 1 and 9999 or
       jsonb_typeof(x->'binder') is distinct from 'string' or jsonb_typeof(x->'variant') is distinct from 'string' or
       jsonb_typeof(x->'grade') is distinct from 'string' or jsonb_typeof(x->'condition') is distinct from 'string' or
       x->>'condition' not in ('NM','LP','MP','HP','DMG','Graded','Sealed'))
       or (select count(distinct x->>'id') from jsonb_array_elements(data->'lots') x)<>jsonb_array_length(data->'lots')
     then raise exception 'Invalid holding'; end if;
     update studio.members set book=data, rev=rev+1,last_write=op where id=me;
   end if;
 elsif action='share' then
   update studio.members set shared=array(select distinct x from jsonb_array_elements_text(args->'binders') x
    where exists(select from jsonb_array_elements(mine.book->'lots') y where y->>'binder'=x)) where id=me;
 elsif action in ('request','approve','remove','propose') then
   select id into peer from studio.members where code=upper(trim(args->>'code')) and id<>me;
   if peer is null then raise exception 'Check the friend code'; end if;
   if action='request' then
     insert into studio.links values(me,peer,false) on conflict do nothing;
   elsif action='approve' then
     update studio.links set approved=true where sender=peer and receiver=me;
   elsif action='remove' then
     delete from studio.links where (sender,receiver) in ((me,peer),(peer,me));
     update studio.offers set stage='cancelled' where (sender,receiver) in ((me,peer),(peer,me)) and stage in ('proposed','accepted');
   else
     if not exists(select from studio.links where approved and (sender,receiver) in ((me,peer),(peer,me)))
      then raise exception 'Friendship required'; end if;
     offered:=studio.bundle(me,coalesce(args->'giving',jsonb_build_array(args->'give')));
     requested:=studio.bundle(peer,coalesce(args->'receiving',jsonb_build_array(args->'take')));
     if (select count(*) from studio.offers where sender=me and stage in ('proposed','accepted'))>=20
      then raise exception 'Close an open offer first'; end if;
     insert into studio.offers(id,sender,receiver,give,take,giving,receiving)
       values((args->>'op')::uuid,me,peer,offered->0,requested->0,offered,requested);
   end if;
 elsif action in ('accept','cancel','confirm') then
   select * into strict o from studio.offers where id=(args->>'id')::uuid and me in (sender,receiver);
   offered:=coalesce(o.giving,jsonb_build_array(o.give));
   requested:=coalesce(o.receiving,jsonb_build_array(o.take));
   if action<>'cancel' and o.stage in ('proposed','accepted') then
     if (jsonb_array_length(offered)>1 or jsonb_array_length(requested)>1) and args->'multi' is distinct from 'true'::jsonb
     then raise exception 'Update Comps to view the complete trade';end if;
     if exists(select from jsonb_array_elements(offered) c where not exists(select from studio.visible(o.sender) x where x=c))
       or exists(select from jsonb_array_elements(requested) c where not exists(select from studio.visible(o.receiver) x where x=c))
       then raise exception 'Card no longer shared';end if;
   end if;
   if action='cancel' and o.stage in ('proposed','accepted') then
     update studio.offers set stage='cancelled' where id=o.id;
   elsif action='accept' and o.stage='proposed' and o.receiver=me then
     update studio.offers set stage='accepted' where id=o.id;
   elsif action='confirm' and o.stage='accepted' then
     update studio.offers set sent=sent or sender=me,received=received or receiver=me where id=o.id returning * into o;
     if o.sent and o.received then
       update studio.members set book=studio.swap_many(book,offered,requested),rev=rev+1,last_write=null where id=o.sender;
       update studio.members set book=studio.swap_many(book,requested,offered),rev=rev+1,last_write=null where id=o.receiver;
       update studio.offers set stage='completed' where id=o.id;
     end if;
   elsif action<>'confirm' or o.stage<>'completed' then raise exception 'Trade unavailable'; end if;
 elsif action<>'read' then raise exception 'Unknown action'; end if;
 select * into strict mine from studio.members where id=me;
 select jsonb_agg(jsonb_build_object('code',m.code,'status',case when l.approved then 'friends' when l.sender=me then 'sent' else 'received' end,
 'cards',case when l.approved then coalesce((select jsonb_agg(x) from studio.visible(m.id) x),'[]') else '[]' end))
 into friend_list from studio.links l join studio.members m on m.id in (l.sender,l.receiver) and m.id<>me
 where me in (l.sender,l.receiver);
 select jsonb_agg(z.entry order by z.created desc) into trades from (
  select t.created,jsonb_build_object('id',t.id,'code',m.code,'outgoing',t.sender=me,'give',t.give,'take',t.take,
    'giving',coalesce(t.giving,jsonb_build_array(t.give)),'receiving',coalesce(t.receiving,jsonb_build_array(t.take)),
    'stage',t.stage,'confirmed',case when t.sender=me then t.sent else t.received end) entry
  from studio.offers t join studio.members m on m.id in (t.sender,t.receiver) and m.id<>me
  where me in (t.sender,t.receiver) and (args->'multi'='true'::jsonb or
  (coalesce(jsonb_array_length(t.giving),1)=1 and coalesce(jsonb_array_length(t.receiving),1)=1)) order by (t.stage in ('accepted','proposed')) desc,t.created desc limit 200) z;
 return jsonb_build_object('rev',mine.rev,'book',mine.book,'code',mine.code,'shared',mine.shared,
    'marks',coalesce((select jsonb_agg(to_jsonb(v)-'member' order by v.day) from studio.valuations v where v.member=me and v.day>=current_date-729),'[]'),
    'friends',coalesce(friend_list,'[]'),'trades',coalesce(trades,'[]'));
end $$;
revoke all on function public.studio_run(text,jsonb) from public,anon;
grant execute on function public.studio_run(text,jsonb) to authenticated;
