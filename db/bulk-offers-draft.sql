-- Draft: apply and test on isolated staging before enabling.
begin;
create function public.tb_bulk_offers(person bigint, items jsonb)
returns text language plpgsql security invoker set search_path='' as $$
declare entry record; result text; total numeric;
begin
 if person is null or person<=0 or items is null or jsonb_typeof(items)<>'array' then return 'invalid'; end if;
 if jsonb_array_length(items) not between 1 and 10 then return 'invalid'; end if;
 begin
  if exists(select 1 from jsonb_to_recordset(items) as x(id uuid,offer uuid,amount bigint)
    where id is null or offer is null or amount is null or amount not between 1 and 10000000000000) then return 'invalid'; end if;
  if (select count(distinct id) from jsonb_to_recordset(items) as x(id uuid,offer uuid,amount bigint))<>jsonb_array_length(items) then return 'invalid'; end if;
  select sum(amount) into total from jsonb_to_recordset(items) as x(id uuid,offer uuid,amount bigint);
 exception when invalid_text_representation or numeric_value_out_of_range then return 'invalid';
 end;
 perform pg_advisory_xact_lock(person);
 if public.tonbay_available(person)<total then return 'insufficient'; end if;
 begin
  for entry in select * from jsonb_to_recordset(items) as x(id uuid,offer uuid,amount bigint) order by id loop
   result:=public.tb_bid(person,entry.id,'bid',entry.offer,entry.amount);
   if result is distinct from 'ok' then
    raise exception using errcode='TB002',message=coalesce(result,'invalid');
   end if;
  end loop;
 exception when sqlstate 'TB002' then
  return case when SQLERRM in ('stale','insufficient','invalid','duplicate','limit') then SQLERRM else 'invalid' end;
 end;
 return 'ok';
end $$;
revoke all on function public.tb_bulk_offers(bigint,jsonb) from public,anon,authenticated;
grant execute on function public.tb_bulk_offers(bigint,jsonb) to service_role;
commit;
