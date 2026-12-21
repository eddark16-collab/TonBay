-- Three free actual price changes per owner/gift, then 0.1 TON each.
-- Re-listing at a changed price counts; same price and first listing are free.
create table public.gb_price_edit_state(
 payer bigint not null check(payer>0), item uuid not null references public.tonbay_gifts(id),
 last_price bigint not null check(last_price between 1 and 10000000000000),
 changes integer not null default 0 check(changes>=0), primary key(payer,item)
);
create table public.gb_price_change_fees(
 request_id uuid primary key, payer bigint not null check(payer>0),
 item uuid not null references public.tonbay_gifts(id), slug text not null,
 operation text not null check(operation in ('list','edit')), expected uuid,
 new_price bigint not null check(new_price between 1 and 10000000000000),
 amount bigint not null check(amount=100000000),
 created_at timestamptz not null default now()
);
alter table public.gb_price_edit_state enable row level security;
alter table public.gb_price_change_fees enable row level security;
revoke all on public.gb_price_edit_state,public.gb_price_change_fees from public,anon,authenticated;
grant select,insert,update on public.gb_price_edit_state to service_role;
grant select,insert on public.gb_price_change_fees to service_role;
create index gb_price_change_fees_payer_idx on public.gb_price_change_fees(payer);
insert into public.gb_price_edit_state(payer,item,last_price)
 select owner_id,id,price from public.tonbay_gifts where offer is not null and price>0;
create function public.gb_set_listing_price(person bigint,item_id uuid,op text,expected uuid,new_price bigint,approved_fee bigint,request_key uuid)
returns text language plpgsql security invoker set search_path='' as $$
declare g public.tonbay_gifts%rowtype; s public.gb_price_edit_state%rowtype; f public.gb_price_change_fees%rowtype; prior bigint; edits integer; changed boolean; fee bigint;
begin
 if person is null or person<=0 or item_id is null or op is null or op not in ('list','edit') or new_price is null or new_price not between 1 and 10000000000000 or approved_fee is null or approved_fee not in (0,100000000) then return 'invalid'; end if;
 if approved_fee>0 and request_key is null then return 'invalid'; end if;
 perform pg_advisory_xact_lock(person);
 if request_key is not null then
  select * into f from public.gb_price_change_fees where request_id=request_key;
  if found then
   if f.payer=person and f.item=item_id and f.operation=op and f.expected is not distinct from expected and f.new_price=new_price then return 'ok'; end if;
   return 'invalid';
  end if;
 end if;
 select * into g from public.tonbay_gifts where id=item_id for update;
 if not found or g.owner_id<>person or g.delivery<>'stored' or g.offer is distinct from expected or (op='list' and g.offer is not null) or (op='edit' and g.offer is null) then return 'stale'; end if;
 select * into s from public.gb_price_edit_state where payer=person and item=item_id;
 prior:=coalesce(s.last_price,g.price); edits:=coalesce(s.changes,0);
 changed:=prior is not null and prior<>new_price;
 fee:=case when changed and edits>=3 then 100000000 else 0 end;
 if fee>approved_fee then return 'fee_required'; end if;
 if fee>0 and public.tonbay_available(person)<fee then return 'insufficient'; end if;
 if op='edit' and g.price=new_price then return 'ok'; end if;
 -- Existing listing guards and event triggers execute on this same atomic update.
 update public.tonbay_gifts set price=new_price,offer=gen_random_uuid() where id=item_id;
 insert into public.gb_price_edit_state(payer,item,last_price,changes)
 values(person,item_id,new_price,edits+case when changed then 1 else 0 end)
 on conflict(payer,item) do update set last_price=excluded.last_price,changes=excluded.changes;
 if fee>0 then
  insert into public.gb_price_change_fees(request_id,payer,item,slug,operation,expected,new_price,amount)
  values(request_key,person,item_id,g.slug,op,expected,new_price,fee);
 end if;
 return 'ok';
end $$;
revoke all on function public.gb_set_listing_price(bigint,uuid,text,uuid,bigint,bigint,uuid) from public,anon,authenticated;
grant execute on function public.gb_set_listing_price(bigint,uuid,text,uuid,bigint,bigint,uuid) to service_role;
CREATE OR REPLACE FUNCTION public.tb_reserves(actor bigint)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
 with sums as (select
 (select coalesce(sum(amount_nano),0) from public.tonbay_topups where tx_hash is not null) deposits,
 (select coalesce(sum(amount),0) from public.tonbay_payouts where status='paid') paid,
 (select coalesce(sum(fee),0) from public.tonbay_trades) fees,
 (select coalesce(sum(amount),0) from public.gb_listing_promotions) promotions,
 (select coalesce(sum(amount),0) from public.gb_price_change_fees) price_changes,
 (select coalesce(sum(amount),0) from public.tb_rewards) rewards)
 select jsonb_build_object('liabilities',(deposits-paid-fees-promotions-price_changes+rewards)::text,'net',(fees+promotions+price_changes-rewards)::text,'priceChangeRevenue',price_changes::text,'promotionRevenue',promotions::text,
 'rewards',rewards::text,'log',coalesce((select jsonb_agg(x) from (select at_time,actor,event,recipient,amount,ref from public.tb_log order by at_time desc limit 50)x),'[]'))
 from sums where actor=8176178257
$function$
;

CREATE OR REPLACE FUNCTION public.tonbay_available(uid bigint)
 RETURNS numeric
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
 select coalesce((select sum(amount_nano) from public.tonbay_topups where telegram_id=uid and tx_hash is not null),0)
 + coalesce((select sum(price-fee) from public.tonbay_trades where seller=uid),0)
 - coalesce((select sum(price) from public.tonbay_trades where buyer=uid),0)
 - coalesce((select sum(amount) from public.tonbay_payouts where telegram_id=uid and status<>'cancelled'),0)
 + coalesce((select sum(amount) from public.tb_rewards where recipient=uid),0)
 - coalesce((select sum(amount) from public.tb_bids where bidder=uid and state='open' and expires>now()),0)
 - coalesce((select sum(amount) from public.gb_listing_promotions where payer=uid),0)
 - coalesce((select sum(amount) from public.gb_price_change_fees where payer=uid),0)
$function$
;

CREATE OR REPLACE FUNCTION public.tonbay_history(uid bigint, skip_rows integer)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
 select coalesce(jsonb_agg(h order by h.at_time desc,h.id),'[]') from (
 select * from (
 select confirmed_at at_time,id,'Deposit' kind,amount_nano delta,0::bigint fee,'confirmed' status,tx_hash hash,null::text detail from public.tonbay_topups where telegram_id=uid and tx_hash is not null
 union all select earned,sale,'Referral',amount,0,'credited',null,null from public.tb_rewards where recipient=uid
 union all select created_at,id,'Withdrawal',-amount,0,status,tx_hash,destination from public.tonbay_payouts where telegram_id=uid
 union all select t.sold_at,t.offer,case when buyer=uid then 'Purchase' else 'Sale' end,
 case when buyer=uid then -t.price else t.price-t.fee end,case when seller=uid then t.fee else 0 end,'completed',null,g.slug
 from public.tonbay_trades t join public.tonbay_gifts g on g.id=t.gift_id where buyer=uid or seller=uid
 union all select created_at,request_id,'Promotion',-amount,0,'completed',null,slug from public.gb_listing_promotions where payer=uid
 union all select created_at,request_id,'Price change',-amount,0,'completed',null,slug from public.gb_price_change_fees where payer=uid
 ) events order by at_time desc,id limit 20 offset skip_rows
 ) h
$function$
;

CREATE OR REPLACE FUNCTION public.tonbay_trade(uid bigint, item uuid, operation text, expected uuid, nano bigint)
 RETURNS text
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare g public.tonbay_gifts%rowtype;
begin
 if uid is null or uid<=0 then return 'invalid'; end if;
 -- Serialize spending across different gifts, then lock this specific listing.
 perform pg_advisory_xact_lock(uid);
 select * into g from public.tonbay_gifts where id=item for update;
 if not found or g.delivery<>'stored' or g.offer is distinct from expected then return 'stale'; end if;
 if operation in ('list','edit') then
   return public.gb_set_listing_price(uid,item,operation,expected,nano,0,null);
 elsif operation='cancel' and g.owner_id=uid and g.offer is not null then
   update public.tonbay_gifts set price=null,offer=null where id=item;
 elsif operation='buy' and g.owner_id<>uid and g.offer is not null and g.price=nano then
   if public.tonbay_available(uid)<g.price then return 'insufficient'; end if;
   insert into public.tonbay_trades(offer,gift_id,buyer,seller,price,fee)
     values(g.offer,item,uid,g.owner_id,g.price,(g.price*public.tb_fee_bps(g.owner_id))/10000);
   update public.tonbay_gifts set owner_id=uid,price=null,offer=null where id=item;
 else return 'invalid'; end if;
 return 'ok';
end $function$
;

