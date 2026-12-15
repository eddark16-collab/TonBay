-- These objects are accessed only by the backend after Telegram authentication.
create table public.tb_inbox (
 id bigint generated always as identity primary key,
 recipient bigint not null check(recipient>0), body text not null,
 created timestamptz not null default now(), seen timestamptz
);
create index tb_inbox_recipient on public.tb_inbox(recipient,id desc);
create index tb_inbox_unseen on public.tb_inbox(recipient) where seen is null;
create table public.tb_sellers (
 uid bigint primary key references public.tb_members(uid),
 alias uuid unique not null default gen_random_uuid(),
 state text not null check(state in ('pending','verified','revoked')),
 updated timestamptz not null default now()
);
create table public.tb_reserve_check (
 singleton boolean primary key default true check(singleton),
 checked timestamptz, balance numeric(38,0), owed numeric(38,0),
 status text check(status in ('covered','short','unknown'))
);
insert into public.tb_reserve_check(singleton) values(true);
create table public.tb_reserve_tokens (token uuid primary key, expires timestamptz not null);
do $$
declare t text;
begin
 foreach t in array array['tb_inbox','tb_sellers','tb_reserve_check','tb_reserve_tokens'] loop
  execute format('alter table public.%I enable row level security',t);
  execute format('revoke all on public.%I from public,anon,authenticated,service_role',t);
  execute format('grant select on public.%I to service_role',t);
 end loop;
end $$;
grant insert,update(seen) on public.tb_inbox to service_role;
grant insert,update(state,updated) on public.tb_sellers to service_role;
grant update on public.tb_reserve_check to service_role;
grant delete on public.tb_reserve_tokens to service_role;
grant usage on sequence public.tb_inbox_id_seq to service_role;

-- Store account activity in-app independently of the Telegram opt-in.
create or replace function public.tb_alert(person bigint,msg text) returns void
language sql security invoker set search_path='' as $$
 insert into public.tb_inbox(recipient,body) select person,msg where person>0 and msg is not null;
 insert into public.tb_alerts(recipient,body) select uid,msg from public.tb_members where uid=person and alerts;
$$;
-- Price watch triggers enqueue a Telegram message directly.
create function public.tb_capture_watch() returns trigger language plpgsql security invoker set search_path='' as $$
begin
 insert into public.tb_inbox(recipient,body) values(new.recipient,new.body);
 return new;
end $$;
create trigger tb_watch_inbox after insert on public.tb_alerts for each row when(new.body like 'Price alert%')
 execute function public.tb_capture_watch();

create function public.tb_notifications(person bigint,through_id bigint default null) returns jsonb
language plpgsql security invoker set search_path='' as $$
begin
 if person is null or person<=0 then raise exception 'Unauthorized'; end if;
 if through_id is not null then
   update public.tb_inbox set seen=now() where recipient=person and seen is null and id<=through_id;
 end if;
 return jsonb_build_object(
  'unread',(select count(*) from public.tb_inbox where recipient=person and seen is null),
  'items',coalesce((select jsonb_agg(jsonb_build_object('id',x.id::text,'at',x.created,'body',x.body,'read',x.seen is not null) order by x.id desc)
   from (select * from public.tb_inbox where recipient=person order by id desc limit 50)x),'[]'::jsonb));
end $$;

-- Public sales data excludes Telegram IDs, wallet addresses, receipts and revenue shares.
create index if not exists tb_history_order on public.tonbay_trades(sold_at desc,offer desc);
create index if not exists tb_history_cycle on public.tonbay_trades(gift_id,seller,sold_at desc);
create function public.tb_market_report(page_no int) returns jsonb
language sql stable security invoker set search_path='' as $$
 with history as (
  select t.offer,t.price,t.sold_at,g.slug,g.id,g.traits
  from public.tonbay_trades t join public.tonbay_gifts g on g.id=t.gift_id
  order by t.sold_at desc,t.offer desc limit 15 offset (15*greatest(0,least(100000,page_no)))
 )
 select jsonb_build_object(
  'volume',coalesce(sum(price),0)::text,'sales',count(*),
  'dayVolume',coalesce(sum(price) filter(where sold_at>=now()-interval '24 hours'),0)::text,
  'daySales',count(*) filter(where sold_at>=now()-interval '24 hours'),
  'listed',(select count(*) from public.tonbay_gifts where delivery='stored' and offer is not null),
  'history',coalesce((select jsonb_agg(jsonb_build_object('slug',h.slug,'id',h.id,'traits',h.traits,
      'nano',h.price::text,'at',h.sold_at) order by h.sold_at desc,h.offer desc) from history h),'[]'::jsonb))
 from public.tonbay_trades
$$;

-- Verification is applied only after custodian review. Bind public badges to a live offer.
create function public.tb_verified_offers() returns jsonb language sql stable security invoker set search_path='' as $$
 select coalesce(jsonb_object_agg(g.offer::text,jsonb_build_object(
   'alias',left(s.alias::text,8),'since',s.updated,
   'sales',(select count(*) from public.tonbay_trades t where t.seller=s.uid))), '{}'::jsonb)
 from public.tonbay_gifts g join public.tb_sellers s on g.owner_id=s.uid
 where g.offer is not null and g.delivery='stored' and s.state='verified'
$$;

create function public.tb_seller(person bigint,op text,subject_id bigint default null) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare current_state text; new_state text; uid_to_check bigint:=person;
begin
 if person is null or person<=0 then raise exception 'Unauthorized'; end if;
 if op in ('review','verify','revoke') then
   if person<>8176178257 then raise exception 'Custodian only'; end if;
   if op='review' then
     return jsonb_build_object('sellers',coalesce((select jsonb_agg(r) from (
       select s.uid::text as id,s.state,s.updated,
        (select count(*) from public.tonbay_gifts g where g.owner_id=s.uid and g.delivery='stored') as gifts,
        (select count(*) from public.tonbay_trades t where t.seller=s.uid) as sales
       from public.tb_sellers s where s.state in ('pending','verified')
       order by s.state,s.updated desc limit 100) r),'[]'::jsonb),
       'available',(select count(*) from public.tonbay_gifts where delivery='stored' and offer is null
        and (unlock_time is null or to_timestamp(unlock_time)<=now())
        and not exists(select from public.tb_live_deals where item=tonbay_gifts.id)
        and not exists(select from public.tb_held_prizes where item=tonbay_gifts.id)),
       'listed',(select count(*) from public.tonbay_gifts where delivery='stored' and offer is not null),
       'cooling',(select count(*) from public.tonbay_gifts where delivery='stored' and to_timestamp(unlock_time)>now()),
       'blocks',(select count(*) from public.tb_log where event='referral.cycle'));
   end if;
   uid_to_check:=subject_id;
   new_state:=case when op='verify' then 'verified' else 'revoked' end;
   update public.tb_sellers set state=new_state,updated=now() where uid=subject_id
   and (state='pending' or (op='revoke' and state='verified'));
   if not found then return jsonb_build_object('error','Refresh the seller queue.'); end if;
   insert into public.tb_log(actor,event,recipient) values(person,'seller.'||new_state,subject_id);
   perform public.tb_alert(subject_id,case when op='verify' then 'TonBay seller badge approved.' else 'TonBay seller badge inactive. Contact support for details.' end);
 elsif op='request' then
   if not exists(select from public.tb_members where uid=person) then return jsonb_build_object('error','Reopen TonBay in Telegram.'); end if;
   insert into public.tb_sellers(uid,state) values(person,'pending')
    on conflict(uid) do update set state='pending',updated=now()
    where tb_sellers.state='revoked' and tb_sellers.updated<now()-interval '1 day';
   if found then
    insert into public.tb_inbox(recipient,body) values(8176178257,'Seller verification requested. Open Admin → Sellers.');
   end if;
 elsif op is distinct from 'status' then raise exception 'Invalid operation'; end if;
 select state into current_state from public.tb_sellers where uid=uid_to_check;
 return jsonb_build_object('state',coalesce(current_state,'none'));
end $$;

-- Only the server worker can consume a short-lived ticket and record an observation.
create function public.tb_take_reserve_token(ticket uuid) returns boolean language plpgsql security invoker set search_path='' as $$
begin
 delete from public.tb_reserve_tokens where token=ticket and expires>now();
 return found;
end $$;

create function public.tb_record_reserves(wallet_nano text) returns text language plpgsql security invoker set search_path='' as $$
declare previous text; current_status text; due numeric; funds numeric;
begin
 select status into previous from public.tb_reserve_check where singleton for update;
 due:=(public.tb_reserves(8176178257)->>'liabilities')::numeric;
 if wallet_nano ~ '^[0-9]{1,38}$' then funds:=wallet_nano::numeric; end if;
 current_status:=case when due is null or due<0 or funds is null then 'unknown' when funds<due then 'short' else 'covered' end;
 update public.tb_reserve_check set checked=clock_timestamp(),balance=funds,owed=due,status=current_status where singleton;
 if current_status is distinct from previous and (previous is not null or current_status<>'covered') then
   perform public.tb_alert(8176178257,case current_status
     when 'short' then 'Reserve warning · short by '||trim_scale((due-funds)/1000000000)||' TON. Check pending payouts and Admin reserves.'
     when 'unknown' then 'Reserve check unavailable. Verify wallet coverage in Admin.'
     else 'Wallet coverage restored. Review Admin reserves.' end);
 end if;
 return current_status;
end $$;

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
  -- A return to any prior seller of this same gift in 24 h closes a trade cycle.
  -- Keep the settled sale and fee, but never mint a new referral credit for the return.
  if who is not null and new.fee>=10 and (who in (new.buyer,new.seller) or exists(
     select from public.tonbay_trades t where t.gift_id=new.gift_id and t.seller=new.buyer
      and t.offer<>new.offer and t.sold_at>=new.sold_at-interval '24 hours')) then
    insert into public.tb_log(actor,event,ref,recipient) values(new.buyer,'referral.cycle',new.offer,who);
    who:=null;
  end if;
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

-- The destination and exact post are fixed server-side. No generic Telegram proxy.
create table public.tb_invite_post(
 singleton boolean primary key default true check(singleton), state text not null default 'ready',
 ticket uuid, expires timestamptz, posted_id bigint, updated_at timestamptz default now()
);
alter table public.tb_invite_post enable row level security;
revoke all on public.tb_invite_post from public,anon,authenticated,service_role;
grant select,update on public.tb_invite_post to service_role;
insert into public.tb_invite_post(singleton) values(true);
create function public.tb_claim_invite(actor bigint,ticket_id uuid) returns boolean language plpgsql security invoker set search_path='' as $$
begin
 update public.tb_invite_post set state='checking',ticket=null,expires=null,updated_at=now()
 where singleton and state in ('ready','permission','unavailable') and
  (actor=8176178257 or (ticket_id is not null and ticket_id=ticket and expires>now()))
  and exists(select from public.tb_campaign where singleton and lower(channel)='tonbaynews');
 return found;
end $$;

do $$
declare f regprocedure;
begin
 for f in select oid::regprocedure from pg_proc where pronamespace='public'::regnamespace and proname in
 ('tb_alert','tb_events','tb_capture_watch','tb_notifications','tb_market_report','tb_verified_offers',
 'tb_seller','tb_take_reserve_token','tb_record_reserves','tb_claim_invite') loop
   execute format('revoke all on function %s from public,anon,authenticated',f);
   execute format('grant execute on function %s to service_role',f);
 end loop;
end $$;
notify pgrst,'reload schema';

-- The proposed prize belongs to an account in Storage, not necessarily the custodian.
-- Only its current authenticated owner can commit it. No asset is reserved on deployment.
create table public.tb_prize_hold (
 round_id uuid primary key, item uuid not null references public.tonbay_gifts,
 sponsor bigint not null, closes timestamptz not null, delivered timestamptz
);
alter table public.tb_prize_hold enable row level security;
revoke all on public.tb_prize_hold from public,anon,authenticated,service_role;
grant select,insert,update(delivered) on public.tb_prize_hold to service_role;
create index tb_hold_item on public.tb_prize_hold(item) where delivered is null;
create view public.tb_held_prizes with (security_invoker=true) as
 select h.* from public.tb_prize_hold h where h.delivered is null and
 (h.closes>now() or exists(select from public.tb_entries e where e.round_id=h.round_id));
revoke all on public.tb_held_prizes from public,anon,authenticated;
grant select on public.tb_held_prizes to service_role;
create function public.tb_protect_prize() returns trigger language plpgsql security invoker set search_path='' as $$
begin
 if tg_table_name='tonbay_gifts' then
   if exists(select from public.tb_held_prizes where item=old.id) then raise exception 'Reserved giveaway prize'; end if;
 elsif tg_table_name='tb_deals' then
   if exists(select from public.tb_held_prizes where item=new.item) then raise exception 'Reserved giveaway prize'; end if;
 elsif tg_table_name='tb_campaign' then
   if exists(select from public.tb_held_prizes where round_id=old.round_id) then raise exception 'Finish giveaway first'; end if;
 elsif tg_table_name='tb_entries' then
   if exists(select from public.tb_prize_hold where round_id=new.round_id and sponsor=new.person_id) then raise exception 'Sponsor cannot enter'; end if;
 end if;
 return new;
end $$;
create trigger tb_no_prize_trade before update of offer,owner_id,delivery on public.tonbay_gifts
 for each row when (old.offer is distinct from new.offer or old.owner_id<>new.owner_id or old.delivery<>new.delivery)
 execute function public.tb_protect_prize();
create trigger tb_no_prize_deal before insert on public.tb_deals for each row execute function public.tb_protect_prize();
create trigger tb_finish_prize before update of round_id on public.tb_campaign for each row execute function public.tb_protect_prize();
create trigger tb_no_self_entry before insert on public.tb_entries for each row execute function public.tb_protect_prize();

create function public.tb_book_prize(person bigint,op text,expected uuid) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare g public.tonbay_gifts%rowtype; c public.tb_campaign%rowtype; hold public.tb_prize_hold%rowtype;
 can_start boolean; unavailable jsonb:='{"error":"Prize unavailable. Refresh Club and check Storage."}';
begin
 if person is null or person<=0 then raise exception 'Unauthorized'; end if;
 if op='status' then
   select * into c from public.tb_campaign;
   select * into g from public.tonbay_gifts where slug='TimelessBook-66007';
 else
   select * into c from public.tb_campaign for update;
   select * into g from public.tonbay_gifts where slug='TimelessBook-66007' for update;
 end if;
 if g.id is null then return unavailable; end if;
 select * into hold from public.tb_prize_hold where round_id=c.round_id;
 can_start:=g.owner_id=person and g.delivery='stored' and g.offer is null
   and not exists(select from public.tb_live_deals where item=g.id)
   and not exists(select from public.tb_prize_hold where item=g.id and delivered is not null)
   and (c.round_id is null or (c.closing<=now() and not exists(select from public.tb_entries where round_id=c.round_id)));
 if op='status' then
   return jsonb_build_object('eligible',can_start,'sponsor',hold.sponsor=person,'committed',hold.round_id is not null,
    'delivered',hold.delivered is not null,'ownerDraft',person=8176178257 and c.round_id is null,
    'unlock',case when can_start or person=8176178257 then g.unlock_time end);
 elsif op='start' and can_start then
   update public.tb_campaign set prize=g.slug,round_id=gen_random_uuid(),winner=null,
     closing=greatest(now()+interval '7 days',to_timestamp(g.unlock_time)+interval '1 day') where singleton returning * into c;
   insert into public.tb_prize_hold values(c.round_id,g.id,person,c.closing,null);
   insert into public.tb_log(actor,event,ref) values(person,'prize.committed',c.round_id);
   insert into public.tb_inbox(recipient,body) values(8176178257,'TimelessBook-66007 giveaway opened by the Storage owner.');
 elsif op='deliver' and person=8176178257 and c.winner is not null and c.round_id=expected and c.closing<=now()
    and hold.item=g.id and hold.delivered is null and g.owner_id=hold.sponsor and g.delivery='stored' and g.offer is null
    and c.winner<>hold.sponsor and exists(select from public.tb_entries where round_id=c.round_id and person_id=c.winner) then
   if (select paused from public.tb_trading_control where singleton for share) is distinct from false then return unavailable; end if;
   update public.tb_prize_hold set delivered=now() where round_id=c.round_id;
   update public.tonbay_gifts set owner_id=c.winner where id=g.id;
   insert into public.tb_log(actor,event,ref,recipient) values(person,'prize.delivered',c.round_id,c.winner);
   perform public.tb_alert(c.winner,'Giveaway won · '||g.slug||' is in your Storage.');
   perform public.tb_alert(hold.sponsor,'Giveaway complete · '||g.slug||' delivered to the winner.');
 else return unavailable; end if;
 return jsonb_build_object('result','ok');
end $$;
revoke all on function public.tb_protect_prize(),public.tb_book_prize(bigint,text,uuid) from public,anon,authenticated;
grant execute on function public.tb_protect_prize(),public.tb_book_prize(bigint,text,uuid) to service_role;
notify pgrst,'reload schema';
