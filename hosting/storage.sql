create table public.studio_objects(
 key text primary key, value text not null,
 etag uuid not null default gen_random_uuid(), touched timestamptz default now() not null
);
alter table public.studio_objects enable row level security;
revoke all on public.studio_objects from public,anon,authenticated;
grant select,insert,update,delete on public.studio_objects to service_role;
insert into public.studio_objects(key,value) values('private/cron',gen_random_uuid()::text||gen_random_uuid()::text);
