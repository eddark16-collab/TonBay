-- Consistent application-data export, not a full project dump.
-- Service role already has access to the application tables. No new login or public grants.
create function public.gb_application_snapshot()
returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare r record; data jsonb; cols jsonb; items jsonb:='[]'::jsonb; total integer:=0;
begin
 if current_user <> 'service_role' then raise exception 'Forbidden'; end if;
 for r in select c.oid,c.relname,c.relrowsecurity,c.relforcerowsecurity from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind='r' and not c.relispartition order by c.relname loop
  execute format('select coalesce(jsonb_agg(to_jsonb(t)),''[]''::jsonb) from public.%I t',r.relname) into data;
  select coalesce(jsonb_agg(jsonb_build_object('name',a.attname,'type',format_type(a.atttypid,a.atttypmod),'not_null',a.attnotnull,'identity',a.attidentity,'generated',a.attgenerated,'default',pg_get_expr(d.adbin,d.adrelid)) order by a.attnum),'[]'::jsonb) into cols from pg_attribute a left join pg_attrdef d on d.adrelid=a.attrelid and d.adnum=a.attnum where a.attrelid=r.oid and a.attnum>0 and not a.attisdropped;
  items:=items||jsonb_build_array(jsonb_build_object('name',r.relname,'rows',data,'count',jsonb_array_length(data),'columns',cols,'rls',r.relrowsecurity,'force_rls',r.relforcerowsecurity,'constraints',(select coalesce(jsonb_agg(jsonb_build_object('name',conname,'definition',pg_get_constraintdef(oid)) order by conname),'[]'::jsonb) from pg_constraint where conrelid=r.oid),'indexes',(select coalesce(jsonb_agg(indexdef order by indexname),'[]'::jsonb) from pg_indexes where schemaname='public' and tablename=r.relname),'triggers',(select coalesce(jsonb_agg(jsonb_build_object('definition',pg_get_triggerdef(oid),'enabled',tgenabled) order by tgname),'[]'::jsonb) from pg_trigger where tgrelid=r.oid and not tgisinternal)));
  total:=total+1;
  if octet_length(items::text)>2500000 then raise exception 'Snapshot exceeds bounded export size'; end if;
 end loop;
 if exists(select 1 from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind in ('p','f','m')) then raise exception 'Unsupported relation type; review export coverage'; end if;
 return jsonb_build_object('format','gembay-app-snapshot-v1','captured_at',statement_timestamp(),'table_count',total,'tables',items,
 'routines',(select coalesce(jsonb_agg(jsonb_build_object('name',p.proname,'definition',pg_get_functiondef(p.oid)) order by p.proname,p.oid),'[]'::jsonb) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.prokind in ('f','p')),
 'views',(select coalesce(jsonb_agg(jsonb_build_object('name',c.relname,'definition',pg_get_viewdef(c.oid,true),'options',c.reloptions) order by c.relname),'[]'::jsonb) from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind='v'),
 'policies',(select coalesce(jsonb_agg(to_jsonb(p) order by p.tablename,p.policyname),'[]'::jsonb) from pg_policies p where schemaname='public'),
 'table_grants',(select coalesce(jsonb_agg(to_jsonb(g) order by g.table_name,g.grantee,g.privilege_type),'[]'::jsonb) from information_schema.role_table_grants g where table_schema='public'),
 'sequences',(select coalesce(jsonb_agg(to_jsonb(s) order by s.sequencename),'[]'::jsonb) from pg_sequences s where schemaname='public'));
end $$;
revoke all on function public.gb_application_snapshot() from public,anon,authenticated,service_role;
grant execute on function public.gb_application_snapshot() to service_role;
-- Sequence SELECT adds no sequence modification privilege.
grant select on all sequences in schema public to service_role;
notify pgrst,'reload schema';
