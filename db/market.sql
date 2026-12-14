-- Run after db/ton.sql. Only verified Telegram transfers belong in this table.
begin;
create table if not exists public.tonbay_gifts (
 id uuid primary key default gen_random_uuid(),
 slug text unique not null,
 receipt text unique not null,
 owner_id bigint not null check(owner_id>0),
 offer uuid unique,
 price bigint check(price between 1 and 10000000000000),
 check ((price is null) = (offer is null))
);
create table if not exists public.tonbay_trades (
 offer uuid primary key,
 gift_id uuid not null references public.tonbay_gifts,
 buyer bigint not null, seller bigint not null,
 price bigint not null check(price>0),
 sold_at timestamptz not null default now(),
 check(buyer<>seller)
);
create index if not exists tonbay_buys on public.tonbay_trades(buyer);
create index if not exists tonbay_sales on public.tonbay_trades(seller);
alter table public.tonbay_gifts enable row level security;
alter table public.tonbay_trades enable row level security;
revoke all on public.tonbay_gifts,public.tonbay_trades from public,anon,authenticated,service_role;
grant select,insert,update on public.tonbay_gifts to service_role;
grant select,insert on public.tonbay_trades to service_role;

create or replace function public.tonbay_available(uid bigint)
returns numeric language sql stable security invoker set search_path='' as $$
 select coalesce((select sum(amount_nano) from public.tonbay_topups where telegram_id=uid and tx_hash is not null),0)
 + coalesce((select sum(price) from public.tonbay_trades where seller=uid),0)
 - coalesce((select sum(price) from public.tonbay_trades where buyer=uid),0)
$$;
create or replace function public.tonbay_trade(uid bigint, item uuid, operation text, expected uuid, nano bigint)
returns text language plpgsql security invoker set search_path='' as $$
declare g public.tonbay_gifts%rowtype;
begin
 if uid is null or uid<=0 then return 'invalid'; end if;
 -- Serialize spending across different gifts, then lock this specific listing.
 perform pg_advisory_xact_lock(uid);
 select * into g from public.tonbay_gifts where id=item for update;
 if not found or g.offer is distinct from expected then return 'stale'; end if;
 if operation='list' and g.owner_id=uid and g.offer is null and nano between 1 and 10000000000000 then
   update public.tonbay_gifts set price=nano,offer=gen_random_uuid() where id=item;
 elsif operation='cancel' and g.owner_id=uid and g.offer is not null then
   update public.tonbay_gifts set price=null,offer=null where id=item;
 elsif operation='buy' and g.owner_id<>uid and g.offer is not null and g.price=nano then
   if public.tonbay_available(uid)<g.price then return 'insufficient'; end if;
   insert into public.tonbay_trades(offer,gift_id,buyer,seller,price)
     values(g.offer,item,uid,g.owner_id,g.price);
   update public.tonbay_gifts set owner_id=uid,price=null,offer=null where id=item;
 else return 'invalid'; end if;
 return 'ok';
end $$;
revoke all on function public.tonbay_available(bigint), public.tonbay_trade(bigint,uuid,text,uuid,bigint) from public,anon,authenticated;
grant execute on function public.tonbay_available(bigint), public.tonbay_trade(bigint,uuid,text,uuid,bigint) to service_role;
create or replace function public.tonbay_topup_state(uid bigint)
returns jsonb language sql stable security invoker set search_path = '' as $$
 select jsonb_build_object(
 'receiver','UQCSAM1bDlPglUndDM8NcMtVjDryprjQ_Y3VLU-NcRtKp9rE',
 'nano',public.tonbay_available(uid)::text,
 'pending',coalesce((select jsonb_agg(p) from (
    select id,amount_nano,created_at from public.tonbay_topups
    where telegram_id=uid and tx_hash is null order by created_at desc limit 10
 ) p),'[]'::jsonb))
;
$$;
revoke all on function public.tonbay_topup_state(bigint) from public,anon,authenticated;
grant execute on function public.tonbay_topup_state(bigint) to service_role;
notify pgrst,'reload schema';
commit;
