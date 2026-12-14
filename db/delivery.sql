alter table public.tonbay_gifts
 add column if not exists delivery text not null default 'stored' check(delivery in ('stored','requested','approved','delivered')),
 add column if not exists request_id uuid unique,
 add column if not exists requested_at timestamptz,
 add column if not exists finished_at timestamptz;
alter table public.tonbay_gifts drop constraint if exists gift_delivery_lock;
alter table public.tonbay_gifts add constraint gift_delivery_lock check(
 (delivery='stored')=(request_id is null) and (delivery='stored' or offer is null));
create or replace function public.tonbay_trade(uid bigint, item uuid, operation text, expected uuid, nano bigint)
returns text language plpgsql security invoker set search_path='' as $$
declare g public.tonbay_gifts%rowtype;
begin
 if uid is null or uid<=0 then return 'invalid'; end if;
 -- Serialize spending across different gifts, then lock this specific listing.
 perform pg_advisory_xact_lock(uid);
 select * into g from public.tonbay_gifts where id=item for update;
 if not found or g.delivery<>'stored' or g.offer is distinct from expected then return 'stale'; end if;
 if operation='list' and g.owner_id=uid and g.offer is null and nano between 1 and 10000000000000 then
   update public.tonbay_gifts set price=nano,offer=gen_random_uuid() where id=item;
 elsif operation='cancel' and g.owner_id=uid and g.offer is not null then
   update public.tonbay_gifts set price=null,offer=null where id=item;
 elsif operation='buy' and g.owner_id<>uid and g.offer is not null and g.price=nano then
   if public.tonbay_available(uid)<g.price then return 'insufficient'; end if;
   insert into public.tonbay_trades(offer,gift_id,buyer,seller,price,fee)
     values(g.offer,item,uid,g.owner_id,g.price,g.price/50);
   update public.tonbay_gifts set owner_id=uid,price=null,offer=null where id=item;
 else return 'invalid'; end if;
 return 'ok';
end $$;
revoke all on function public.tonbay_available(bigint), public.tonbay_trade(bigint,uuid,text,uuid,bigint) from public,anon,authenticated;
grant execute on function public.tonbay_available(bigint), public.tonbay_trade(bigint,uuid,text,uuid,bigint) to service_role;

create or replace function public.tonbay_delivery(uid bigint,item uuid,op text,ref uuid)
returns text language plpgsql security invoker set search_path='' as $$
declare g public.tonbay_gifts%rowtype;
begin
 select * into g from public.tonbay_gifts where id=item for update;
 if not found or g.offer is not null or g.request_id is distinct from ref then return 'stale'; end if;
 if op='request' and g.owner_id=uid and g.delivery='stored' then
   update public.tonbay_gifts set delivery='requested',request_id=gen_random_uuid(),requested_at=now() where id=item;
 elsif g.delivery='requested' and ((op='undo' and g.owner_id=uid) or (op='decline' and uid=8176178257)) then
   update public.tonbay_gifts set delivery='stored',request_id=null,requested_at=null where id=item;
 elsif op='approve' and uid=8176178257 and g.delivery='requested' then
   update public.tonbay_gifts set delivery='approved' where id=item;
 elsif op='finish' and uid=8176178257 and g.delivery='approved' then
   update public.tonbay_gifts set delivery='delivered',finished_at=now() where id=item;
 else return 'invalid'; end if;
 return 'ok';
end $$;
revoke all on function public.tonbay_delivery(bigint,uuid,text,uuid) from public,anon,authenticated;
grant execute on function public.tonbay_delivery(bigint,uuid,text,uuid) to service_role;
notify pgrst,'reload schema';
