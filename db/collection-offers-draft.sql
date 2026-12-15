-- Collection offers: review and test before applying to production.
begin;
create table public.tb_collection_offers (
 id uuid primary key default gen_random_uuid(),
 bidder bigint not null check(bidder>0),
 collection text not null check(length(collection) between 1 and 150),
 amount bigint not null check(amount between 1 and 10000000000000),
 expires timestamptz not null default now()+interval '24 hours',
 state text not null default 'open' check(state in ('open','accepted','cancelled')),
 created timestamptz not null default now()
);
alter table public.tb_collection_offers enable row level security;
revoke all on public.tb_collection_offers from public,anon,authenticated;
grant select,insert on public.tb_collection_offers to service_role;
grant update(state) on public.tb_collection_offers to service_role;
create index on public.tb_collection_offers(bidder,expires) where state='open';
create index on public.tb_collection_offers(collection,amount desc) where state='open';
create or replace function public.tonbay_available(uid bigint)
returns numeric language sql stable set search_path='' as $$
 select coalesce((select sum(amount_nano) from public.tonbay_topups where telegram_id=uid and tx_hash is not null),0)
 + coalesce((select sum(price-fee) from public.tonbay_trades where seller=uid),0)
 - coalesce((select sum(price) from public.tonbay_trades where buyer=uid),0)
 - coalesce((select sum(amount) from public.tonbay_payouts where telegram_id=uid and status<>'cancelled'),0)
 + coalesce((select sum(amount) from public.tb_rewards where recipient=uid),0)
 - coalesce((select sum(amount) from public.tb_bids where bidder=uid and state='open' and expires>now()),0)
 - coalesce((select sum(amount) from public.tb_collection_offers where bidder=uid and state='open' and expires>now()),0)
$$;
create function public.tb_collection_action(person bigint,op text,collection_name text,token uuid,item uuid,nano bigint)
returns text language plpgsql security invoker set search_path='' as $$
declare b public.tb_collection_offers%rowtype; g public.tonbay_gifts%rowtype; payer bigint;
begin
 if person is null or person<=0 then return 'invalid'; end if;
 if op='accept' then select bidder into payer from public.tb_collection_offers where id=token; else payer:=person; end if;
 if payer is null then return 'stale'; end if;
 perform pg_advisory_xact_lock(payer);
 if op='create' then
  collection_name:=lower(trim(collection_name));
  if collection_name is null or length(collection_name) not between 1 and 150 then return 'invalid'; end if;
  if nano is null or nano not between 1 and 10000000000000 or collection_name is null or not exists(select 1 from public.tonbay_gifts where lower(coalesce(nullif(traits->>'collection',''),split_part(slug,'-',1)))=collection_name and delivery='stored') then return 'invalid'; end if;
  if (select count(*) from public.tb_collection_offers where bidder=person and created>now()-interval '1 hour')>=30 then return 'limit'; end if;
  if (select count(*) from public.tb_collection_offers where bidder=person and state='open' and expires>now())>=20 then return 'limit'; end if;
  if public.tonbay_available(person)<nano then return 'insufficient'; end if;
  insert into public.tb_collection_offers(bidder,collection,amount) values(person,collection_name,nano);
  return 'ok';
 end if;
 if op='accept' then
  select * into g from public.tonbay_gifts where id=item for update;
  if not found or g.owner_id<>person or g.delivery<>'stored' then return 'stale'; end if;
 end if;
 select * into b from public.tb_collection_offers where id=token and state='open' and expires>clock_timestamp() for update;
 if not found then return 'stale'; end if;
 if op='cancel' and b.bidder=person then
  update public.tb_collection_offers set state='cancelled' where id=token;
 elsif op='accept' and b.bidder<>person and b.amount=nano and b.collection=lower(coalesce(nullif(g.traits->>'collection',''),split_part(g.slug,'-',1))) then
  -- The reservation may have expired between transaction start and row lock.
  if b.expires<=clock_timestamp() then return 'stale'; end if;
  if public.tonbay_available(b.bidder)<0 then return 'insufficient'; end if;
  update public.tb_collection_offers set state='accepted' where id=token;
  insert into public.tonbay_trades(offer,gift_id,buyer,seller,price,fee) values(gen_random_uuid(),g.id,b.bidder,person,b.amount,b.amount*public.tb_fee_bps(person)/10000);
  update public.tonbay_gifts set owner_id=b.bidder,price=null,offer=null where id=g.id;
 else return 'invalid'; end if;
 return 'ok';
end $$;
revoke all on function public.tb_collection_action(bigint,text,text,uuid,uuid,bigint) from public,anon,authenticated;
grant execute on function public.tb_collection_action(bigint,text,text,uuid,uuid,bigint) to service_role;
commit;
