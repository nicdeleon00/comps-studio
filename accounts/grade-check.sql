create table public.studio_grade_cache (
 product integer not null check(product>0),
 day date not null default (now() at time zone 'utc')::date,
 requester uuid references auth.users on delete set null,
 response jsonb,
 primary key (day,product)
);
alter table public.studio_grade_cache enable row level security;
revoke all on public.studio_grade_cache from public,anon,authenticated;
grant select,insert,delete,update on public.studio_grade_cache to service_role;
create index studio_grade_requests on public.studio_grade_cache(requester,day);
create function public.reserve_grade(requester_id uuid,product_id integer) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare
 today date:=(now() at time zone 'utc')::date;
 cached jsonb;
begin
 perform pg_advisory_xact_lock(827201);
 delete from public.studio_grade_cache where day<today-1;
 select response into cached from public.studio_grade_cache where day=today and product=product_id;
 if found then return coalesce(cached,'{"busy":true}'::jsonb);end if;
 if (select count(*) from public.studio_grade_cache where day=today)>=135 or
    (select count(*) from public.studio_grade_cache where day=today and requester=requester_id)>=20
 then return '{"limit":true}'::jsonb;end if;
 insert into public.studio_grade_cache(day,product,requester) values(today,product_id,requester_id);
 return jsonb_build_object('reserved',today);
end $$;
revoke all on function public.reserve_grade(uuid,integer) from public,anon,authenticated;
grant execute on function public.reserve_grade(uuid,integer) to service_role;
