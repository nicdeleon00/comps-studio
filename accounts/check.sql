-- Run in a disposable database or one rollback-only transaction.
begin;
do $$
declare
 ids uuid[]:='{}'; codes text[]:='{}'; i int; res jsonb; lot jsonb; args jsonb; op uuid:=gen_random_uuid();
begin
 for i in 1..11 loop
  ids[i]:=gen_random_uuid();
  insert into auth.users(id,email,email_confirmed_at) values(ids[i],ids[i]::text||'@example.invalid',now());
  perform set_config('request.jwt.claim.sub',ids[i]::text,true);
  if i=11 then
   begin
    perform public.studio_run('read');
    raise exception 'Eleventh account admitted';
   exception when others then if sqlerrm<>'All ten places are taken' then raise; end if; end;
   exit;
  end if;
  res:=public.studio_run('read');
  codes[i]:=res->>'code';
  lot:=jsonb_build_object('id','lot'||i,'product',i,'binder','Main','variant','Holofoil','grade','','condition','NM','paid',800,'count',1,'added',1);
  args:=jsonb_build_object('book',(res->'book')||jsonb_build_object('lots',jsonb_build_array(lot)),'op',gen_random_uuid(),'rev',0);
  res:=public.studio_run('save',args);
  res:=public.studio_run('save',args);
  if res->>'rev'<>'1' then raise exception 'Duplicate write'; end if;
  begin
    perform public.studio_run('save',args||jsonb_build_object('op',gen_random_uuid()));
    raise exception 'Stale edit accepted';
  exception when others then if sqlerrm<>'Version conflict' then raise; end if; end;
 end loop;
 perform set_config('request.jwt.claim.sub',ids[1]::text,true);
 res:=public.studio_run('mark','{"rev":1,"raw":111,"graded":222,"sealed":333,"missing":1}');
 res:=public.studio_run('mark','{"rev":1,"raw":444,"graded":222,"sealed":333,"missing":0}');
 if jsonb_array_length(res->'marks')<>1 or res#>>'{marks,0,raw}'<>'444' then raise exception 'Duplicate daily mark';end if;
 begin
  perform public.studio_run('mark','{"rev":0,"raw":1,"graded":2,"sealed":3,"missing":0}');
  raise exception 'Accepted stale valuation';
 exception when others then if sqlerrm<>'Refresh this library first' then raise;end if;end;
 perform public.studio_run('share','{"binders":["Main"]}');
 perform public.studio_run('request',jsonb_build_object('code',codes[2]));
 perform set_config('request.jwt.claim.sub',ids[2]::text,true);
 res:=public.studio_run('read');
 if res#>'{friends,0,cards}' is distinct from '[]'::jsonb then raise exception 'Leaked before consent'; end if;
 res:=public.studio_run('approve',jsonb_build_object('code',codes[1]));
 if res#>>'{friends,0,cards,0,id}' is distinct from 'lot1' or (res#>'{friends,0,cards,0}') ? 'paid' then raise exception 'Visibility error'; end if;
 perform public.studio_run('share','{"binders":["Main"]}');
 if res->'marks'<>'[]'::jsonb or (res->'friends')::text like '%"marks"%' then raise exception 'Valuation leak';end if;
 begin
  perform public.studio_run('propose',jsonb_build_object('code',codes[1],'giving',jsonb_build_array('lot2','lot2'),'receiving',jsonb_build_array('lot1'),'op',gen_random_uuid()));
  raise exception 'Accepted two copies of the same lot';
 exception when others then if sqlerrm<>'Duplicate selection' then raise;end if;end;
 begin
  perform public.studio_run('propose',jsonb_build_object('code',codes[1],'giving',jsonb_build_array('lot1'),'receiving',jsonb_build_array('lot2'),'op',gen_random_uuid()));
  raise exception 'Accepted wrong owner';
 exception when others then if sqlerrm<>'Card no longer shared' then raise;end if;end;
 args:=jsonb_build_object('code',codes[1],'give','lot2','take','lot1','op',op);
 res:=public.studio_run('propose',args);
 args:=jsonb_build_object('id',op);
 perform set_config('request.jwt.claim.sub',ids[3]::text,true);
 begin
  perform public.studio_run('accept',args);
  raise exception 'Outsider accepted';
 exception when no_data_found then null; end;
 perform set_config('request.jwt.claim.sub',ids[1]::text,true);
 perform public.studio_run('accept',args);
 perform public.studio_run('confirm',args);
 res:=public.studio_run('confirm',args);
 if res#>>'{book,lots,0,product}' is distinct from '1' then raise exception 'Single confirmation transferred'; end if;
 perform set_config('request.jwt.claim.sub',ids[2]::text,true);
 perform public.studio_run('share','{"binders":[]}');
 begin
  perform public.studio_run('confirm',args);
  raise exception 'Traded unavailable card';
 exception when others then if sqlerrm<>'Card no longer shared' then raise; end if; end;
 perform public.studio_run('share','{"binders":["Main"]}');
 perform public.studio_run('confirm',args);
 res:=public.studio_run('confirm',args);
 if res#>>'{book,lots,0,product}' is distinct from '1' or res->>'rev'<>'2' or res#>'{book,lots,0}' ? 'paid' then raise exception 'Incorrect trade'; end if;
 perform public.studio_run('remove',jsonb_build_object('code',codes[1]));
 perform set_config('request.jwt.claim.sub',ids[1]::text,true);
 res:=public.studio_run('read');
 if res#>>'{book,lots,0,product}' is distinct from '2' or res->>'rev'<>'2' or res->'friends'<>'[]'::jsonb then raise exception 'Trade or removal failed'; end if;
end $$;
select 'All account and trade checks passed' as result;
rollback;
