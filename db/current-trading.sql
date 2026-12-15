-- Snapshot of deployed trade and membership functions for isolated regression tests.
CREATE OR REPLACE FUNCTION public.tb_bid(person bigint, item_id uuid, op text, token uuid, price_nano bigint)
 RETURNS text
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare g public.tonbay_gifts%rowtype; b public.tb_bids%rowtype;
begin
 if person is null or person<=0 then return 'invalid'; end if;
 if op='acceptBid' then
  perform pg_advisory_xact_lock(bidder) from public.tb_bids where id=token and seller=person;
 else perform pg_advisory_xact_lock(person); end if;
 select * into g from public.tonbay_gifts where id=item_id for update;
 if not found or g.delivery<>'stored' or g.offer is null then return 'stale'; end if;
 if op='bid' then
  if token is distinct from g.offer or person=g.owner_id or price_nano is null or price_nano<1 or price_nano>=g.price then return 'invalid'; end if;
  update public.tb_bids set state='expired' where listing=token and bidder=person and state='open' and expires<=now();
  if exists(select 1 from public.tb_bids where listing=token and bidder=person and state='open') then return 'duplicate'; end if;
  if (select count(*) from public.tb_bids where bidder=person and created>now()-interval '1 hour')>=30 then return 'limit'; end if;
  if public.tonbay_available(person)<price_nano then return 'insufficient'; end if;
  insert into public.tb_bids(item,listing,bidder,seller,amount) values(g.id,g.offer,person,g.owner_id,price_nano);
  return 'ok';
 end if;
 select * into b from public.tb_bids where id=token and item=g.id and listing=g.offer and state='open' and expires>now() for update;
 if not found then return 'stale'; end if;
 if op='cancelBid' and person=b.bidder then
  update public.tb_bids set state='cancelled' where id=token;
 elsif op='declineBid' and person=g.owner_id then
  update public.tb_bids set state='declined' where id=token;
 elsif op='acceptBid' and person=g.owner_id and b.seller=person and b.amount=price_nano then
  if b.expires<=clock_timestamp() then return 'stale'; end if;
  update public.tb_bids set state='accepted' where id=token;
  insert into public.tonbay_trades(offer,gift_id,buyer,seller,price,fee)
   values(g.offer,g.id,b.bidder,person,b.amount,(b.amount*public.tb_fee_bps(person))/10000);
  update public.tonbay_gifts set owner_id=b.bidder,price=null,offer=null where id=g.id;
 else return 'invalid'; end if;
 return 'ok';
end $function$
;
CREATE OR REPLACE FUNCTION public.tb_events()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare who bigint; what text; slug_name text; value_nano bigint; target bigint; key_id uuid;
begin
 if tg_table_name='tonbay_gifts' then
  if old.offer is distinct from new.offer and old.offer is not null then
   update public.tb_bids set state='closed' where listing=old.offer and state='open';
  end if;
  if old.delivery=new.delivery then return new; end if;
  who:=case when new.delivery='requested' then new.owner_id else nullif(current_setting('tonbay.actor',true),'')::bigint end;
  what:='gift.'||new.delivery; target:=new.owner_id; key_id:=new.id;
  if new.delivery='requested' then perform public.tb_alert(8176178257,'Gift withdrawal requested · '||new.slug); end if;
  perform public.tb_alert(target,new.slug||' · '||new.delivery);
 elsif tg_table_name='tonbay_trades' then
  select slug into slug_name from public.tonbay_gifts where id=new.gift_id;
  select inviter into who from public.tb_members where uid=new.buyer and inviter<>new.seller;
  if who is null then select inviter into who from public.tb_members where uid=new.seller and inviter<>new.buyer; end if;
  if who is not null and new.fee>=10 then
    insert into public.tb_rewards(sale,recipient,amount) values(new.offer,who,new.fee/10);
    perform public.tb_alert(who,'Referral reward · '||trim_scale((new.fee/10)::numeric/1000000000)||' TON');
  end if;
  perform public.tb_alert(new.seller,'Sold '||slug_name||' · received '||trim_scale((new.price-new.fee)::numeric/1000000000)||' TON');
  perform public.tb_alert(new.buyer,'Purchased '||slug_name||' · '||trim_scale(new.price::numeric/1000000000)||' TON');
  what:='sale'; key_id:=new.offer; who:=new.buyer; target:=new.seller; value_nano:=new.price;
 elsif tg_table_name='tb_bids' then
  select slug into slug_name from public.tonbay_gifts where id=new.item;
  if new.state='open' then perform public.tb_alert(new.seller,'New offer · '||slug_name||' · '||trim_scale(new.amount::numeric/1000000000)||' TON');
  elsif new.state in ('declined','closed') then perform public.tb_alert(new.bidder,slug_name||' · offer '||new.state); end if;
  return new;
 elsif tg_table_name='tonbay_topups' then
  if new.tx_hash is null or old.tx_hash is not null then return new; end if;
  perform public.tb_alert(new.telegram_id,'Deposit confirmed · '||trim_scale(new.amount_nano::numeric/1000000000)||' TON');
  return new;
 elsif tg_table_name='tonbay_payouts' then
  if tg_op='UPDATE' and old.status=new.status then return new; end if;
  what:='payout.'||new.status; target:=new.telegram_id; key_id:=new.id; value_nano:=new.amount;
  who:=case when new.status='queued' then target when new.status='signing' then 8176178257 else nullif(current_setting('tonbay.actor',true),'')::bigint end;
  if new.status='queued' then perform public.tb_alert(8176178257,'Withdrawal requested · '||trim_scale(new.amount::numeric/1000000000)||' TON');
  elsif new.status in ('paid','cancelled') then perform public.tb_alert(target,'Withdrawal '||new.status||' · '||trim_scale(new.amount::numeric/1000000000)||' TON'); end if;
 end if;
 insert into public.tb_log(actor,event,ref,amount,recipient) values(who,what,key_id,value_nano,target);
 return new;
end $function$
;
CREATE OR REPLACE FUNCTION public.tb_fee_bps(person bigint)
 RETURNS integer
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$ select case when person=8176178257 then 120 when v>=20000000000000 then 120 when v>=5000000000000 then 140 when v>=2000000000000 then 160 when v>=500000000000 then 180 when v>=100000000000 then 190 else 200 end from (select coalesce(sum(price),0) v from public.tonbay_trades where (buyer=person or seller=person) and buyer<>seller) s $function$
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
 if operation='list' and g.owner_id=uid and g.offer is null and nano between 1 and 10000000000000 then
   update public.tonbay_gifts set price=nano,offer=gen_random_uuid() where id=item;
 elsif operation='edit' and g.owner_id=uid and g.offer is not null and nano between 1 and 10000000000000 then
   if nano=g.price then return 'ok'; end if;
   update public.tonbay_gifts set price=nano,offer=gen_random_uuid() where id=item;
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
