-- Paid listing promotion: 2 TON, 24 hours, no renewal.
create table public.gb_listing_promotions (
 request_id uuid primary key,
 payer bigint not null check(payer>0),
 item uuid not null references public.tonbay_gifts(id),
 listing uuid not null,
 slug text not null,
 amount bigint not null check(amount=2000000000),
 created_at timestamptz not null default now(),
 expires_at timestamptz not null,
 check(expires_at=created_at+interval '24 hours')
);
alter table public.gb_listing_promotions enable row level security;
revoke all on public.gb_listing_promotions from public,anon,authenticated;
grant select,insert on public.gb_listing_promotions to service_role;
create index gb_promotion_payer_idx on public.gb_listing_promotions(payer);
create index gb_promotion_listing_idx on public.gb_listing_promotions(listing,expires_at);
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
 (select coalesce(sum(amount),0) from public.tb_rewards) rewards)
 select jsonb_build_object('liabilities',(deposits-paid-fees-promotions+rewards)::text,'net',(fees+promotions-rewards)::text,'promotionRevenue',promotions::text,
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
 ) events order by at_time desc,id limit 20 offset skip_rows
 ) h
$function$
;

create function public.gb_promote_listing(person bigint, item_id uuid, expected uuid, request_key uuid)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare g public.tonbay_gifts%rowtype; p public.gb_listing_promotions%rowtype; started timestamptz;
begin
 if person is null or person<=0 or item_id is null or expected is null or request_key is null then return jsonb_build_object('result','invalid'); end if;
 perform pg_advisory_xact_lock(person);
 select * into p from public.gb_listing_promotions where request_id=request_key;
 if found then
   if p.payer<>person or p.item<>item_id or p.listing<>expected then return jsonb_build_object('result','invalid'); end if;
   return jsonb_build_object('result','ok','expiresAt',p.expires_at);
 end if;
 if not exists(select 1 from public.tb_trading_control where singleton and not paused) then return jsonb_build_object('result','paused'); end if;
 select * into g from public.tonbay_gifts where id=item_id for update;
 if not found or g.owner_id<>person or g.delivery<>'stored' or g.offer is distinct from expected or not exists(select 1 from public.gb_open_listings where id=item_id and offer=expected) then return jsonb_build_object('result','stale'); end if;
 select * into p from public.gb_listing_promotions where listing=expected and expires_at>clock_timestamp() order by expires_at desc limit 1;
 if found then return jsonb_build_object('result','already','expiresAt',p.expires_at); end if;
 if public.tonbay_available(person)<2000000000 then return jsonb_build_object('result','insufficient'); end if;
 started:=clock_timestamp();
 insert into public.gb_listing_promotions(request_id,payer,item,listing,slug,amount,created_at,expires_at)
 values(request_key,person,item_id,expected,g.slug,2000000000,started,started+interval '24 hours') returning * into p;
 return jsonb_build_object('result','ok','expiresAt',p.expires_at);
end $$;
revoke all on function public.gb_promote_listing(bigint,uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function public.gb_promote_listing(bigint,uuid,uuid,uuid) to service_role;
