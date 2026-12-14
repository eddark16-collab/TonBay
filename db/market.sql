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
alter table public.tonbay_gifts add column if not exists delivery text not null default 'stored' check(delivery in ('stored','requested','approved','delivered'));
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

alter table public.tonbay_trades add column if not exists fee bigint not null default 0 check(fee between 0 and price);
create table if not exists public.tonbay_payouts (
 id uuid primary key, telegram_id bigint not null check(telegram_id>0),
 destination text not null, amount bigint not null check(amount between 100000000 and 10000000000000),
 status text not null default 'queued' check(status in ('queued','signing','paid','cancelled')),
 created_at timestamptz not null default now(), claimed_at timestamptz,
 tx_hash text unique check(tx_hash ~ '^[a-f0-9]{64}'),
 check((status='paid')=(tx_hash is not null))
);
create unique index if not exists one_payout on public.tonbay_payouts(telegram_id) where status in ('queued','signing');
alter table public.tonbay_payouts enable row level security;
revoke all on public.tonbay_payouts from public,anon,authenticated,service_role;
grant select,insert,update(status,claimed_at,tx_hash) on public.tonbay_payouts to service_role;

create or replace function public.tonbay_available(uid bigint)
returns numeric language sql stable security invoker set search_path='' as $$
 select coalesce((select sum(amount_nano) from public.tonbay_topups where telegram_id=uid and tx_hash is not null),0)
 + coalesce((select sum(price-fee) from public.tonbay_trades where seller=uid),0)
 - coalesce((select sum(price) from public.tonbay_trades where buyer=uid),0)
 - coalesce((select sum(amount) from public.tonbay_payouts where telegram_id=uid and status<>'cancelled'),0)
$$;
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
create or replace function public.tonbay_topup_state(uid bigint)
returns jsonb language sql stable security invoker set search_path = '' as $$
 select jsonb_build_object(
 'receiver','UQA_4SHKe8pIALeQZU7K8LF5LdlU2c8Wc8Q0wYpZfA4vxGhc',
 'nano',public.tonbay_available(uid)::text,
 'pending',coalesce((select jsonb_agg(p) from (
    select id,amount_nano,created_at from public.tonbay_topups
    where telegram_id=uid and tx_hash is null order by created_at desc limit 10
 ) p),'[]'::jsonb))
;
$$;
revoke all on function public.tonbay_topup_state(bigint) from public,anon,authenticated;
grant execute on function public.tonbay_topup_state(bigint) to service_role;
create or replace function public.tonbay_reserve(uid bigint, ref uuid, dest text, nano bigint)
returns text language plpgsql security invoker set search_path='' as $$
begin
 perform pg_advisory_xact_lock(uid);
 if exists(select 1 from public.tonbay_payouts where telegram_id=uid and status in ('queued','signing')) then return 'pending'; end if;
 if public.tonbay_available(uid)<nano then return 'insufficient'; end if;
 insert into public.tonbay_payouts(id,telegram_id,destination,amount) values(ref,uid,dest,nano);
 return 'queued';
end $$;
create or replace function public.tonbay_history(uid bigint, skip_rows integer)
returns jsonb language sql stable security invoker set search_path='' as $$
 select coalesce(jsonb_agg(h order by h.at_time desc,h.id),'[]') from (
 select * from (
 select confirmed_at at_time,id,'Deposit' kind,amount_nano delta,0::bigint fee,'confirmed' status,tx_hash hash,null::text detail from public.tonbay_topups where telegram_id=uid and tx_hash is not null
 union all select created_at,id,'Withdrawal',-amount,0,status,tx_hash,destination from public.tonbay_payouts where telegram_id=uid
 union all select t.sold_at,t.offer,case when buyer=uid then 'Purchase' else 'Sale' end,
 case when buyer=uid then -t.price else t.price-t.fee end,case when seller=uid then t.fee else 0 end,'completed',null,g.slug
 from public.tonbay_trades t join public.tonbay_gifts g on g.id=t.gift_id where buyer=uid or seller=uid
 ) events order by at_time desc,id limit 20 offset skip_rows
 ) h
$$;
revoke all on function public.tonbay_reserve(bigint,uuid,text,bigint), public.tonbay_history(bigint,integer) from public,anon,authenticated;
grant execute on function public.tonbay_reserve(bigint,uuid,text,bigint), public.tonbay_history(bigint,integer) to service_role;
-- SQL Editor only. A second claim never returns a payment link.
create or replace function public.tonbay_claim(ref uuid)
returns text language sql security invoker set search_path='' as $$
 update public.tonbay_payouts set status='signing',claimed_at=now()
 where id=ref and status='queued'
 returning 'ton://transfer/'||destination||'?amount='||amount||'&text=TBOUT-'||id
$$;
revoke all on function public.tonbay_claim(uuid) from public,anon,authenticated,service_role;
notify pgrst,'reload schema';
commit;
