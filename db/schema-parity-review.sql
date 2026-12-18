-- Read-only schema inventory. Run separately in beta and production; compare outputs.
select 'table' as kind,table_name as name,'' as signature from information_schema.tables where table_schema='public' and table_type='BASE TABLE'
union all select 'column',table_name||'.'||column_name,concat_ws('|',data_type,is_nullable,column_default) from information_schema.columns where table_schema='public'
union all select 'routine',p.proname||'('||pg_get_function_identity_arguments(p.oid)||')',md5(pg_get_functiondef(p.oid)) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.prokind in ('f','p')
union all select 'trigger',c.relname||'.'||t.tgname,pg_get_triggerdef(t.oid) from pg_trigger t join pg_class c on c.oid=t.tgrelid join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and not t.tgisinternal
order by 1,2;
