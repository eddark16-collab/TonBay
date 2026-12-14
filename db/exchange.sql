alter table public.tonbay_gifts add column if not exists traits jsonb not null default '{}',
 add column if not exists thumb text, add column if not exists animation text;
create table public.tb_members(
 uid bigint primary key check(uid>0), code uuid unique not null default gen_random_uuid(),
 inviter bigint references public.tb_members(uid), alerts boolean not null default false,
 joined timestamptz default now(),check(uid<>inviter));
create table public.tb_rewards(
 sale uuid primary key references public.tonbay_trades(offer), recipient bigint not null,
 amount bigint not null check(amount>0), earned timestamptz default now());
create index on public.tb_rewards(recipient);
create table public.tb_favorites(uid bigint, gift uuid references public.tonbay_gifts, primary key(uid,gift));
create table public.tb_bids(
 id uuid primary key default gen_random_uuid(), item uuid not null references public.tonbay_gifts,
 listing uuid not null,bidder bigint not null,seller bigint not null,amount bigint not null check(amount>0),
 created timestamptz not null default now(),expires timestamptz not null default now()+interval '24 hours',
 state text not null default 'open' check(state in ('open','expired','accepted','declined','cancelled','closed')),
 check(bidder<>seller));
create unique index on public.tb_bids(listing,bidder) where state='open';
create index on public.tb_bids(bidder,expires) where state='open';
create table public.tb_log(
 id uuid primary key default gen_random_uuid(), at_time timestamptz not null default now(),
 actor bigint, event text not null, ref uuid, amount bigint, recipient bigint);
create index on public.tb_log(at_time desc);
create table public.tb_alerts(
 id uuid primary key default gen_random_uuid(), recipient bigint not null, body text not null,
 created timestamptz default now(), tries int default 0, retry timestamptz default now(), sent timestamptz);
create index on public.tb_alerts(retry) where sent is null;
do $$
declare t text;
begin
 foreach t in array array['tb_members','tb_rewards','tb_favorites','tb_bids','tb_log','tb_alerts'] loop
  execute format('alter table public.%I enable row level security',t);
  execute format('revoke all on public.%I from public,anon,authenticated,service_role',t);
  execute format('grant select,insert on public.%I to service_role',t);
 end loop;
end $$;
grant update(alerts) on public.tb_members to service_role;
grant delete on public.tb_favorites to service_role;
grant update(state) on public.tb_bids to service_role;
grant update(tries,retry,sent) on public.tb_alerts to service_role;
insert into public.tb_members(uid)
 select telegram_id from public.tonbay_users where telegram_id>0
 union select telegram_id from public.tonbay_topups where telegram_id>0
 union select owner_id from public.tonbay_gifts
 union select buyer from public.tonbay_trades union select seller from public.tonbay_trades;

create function public.tb_join(person bigint, invitation uuid)
returns boolean language plpgsql set search_path='' as $$
begin
 insert into public.tb_members(uid,inviter) values(person,
 (select uid from public.tb_members where code=invitation and uid<>person))
 on conflict(uid) do nothing;
 return found;
end;
$$;

create or replace function public.tonbay_available(uid bigint)
returns numeric language sql stable set search_path='' as $$
 select coalesce((select sum(amount_nano) from public.tonbay_topups where telegram_id=uid and tx_hash is not null),0)
 + coalesce((select sum(price-fee) from public.tonbay_trades where seller=uid),0)
 - coalesce((select sum(price) from public.tonbay_trades where buyer=uid),0)
 - coalesce((select sum(amount) from public.tonbay_payouts where telegram_id=uid and status<>'cancelled'),0)
 + coalesce((select sum(amount) from public.tb_rewards where recipient=uid),0)
 - coalesce((select sum(amount) from public.tb_bids where bidder=uid and state='open' and expires>now()),0)
$$;

create function public.tb_bid(person bigint,item_id uuid,op text,token uuid,price_nano bigint)
returns text language plpgsql set search_path='' as $$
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
   values(g.offer,g.id,b.bidder,person,b.amount,b.amount/50);
  update public.tonbay_gifts set owner_id=b.bidder,price=null,offer=null where id=g.id;
 else return 'invalid'; end if;
 return 'ok';
end $$;

create function public.tb_alert(person bigint,msg text) returns void language sql set search_path='' as $$
 insert into public.tb_alerts(recipient,body)
 select uid,msg from public.tb_members where uid=person and alerts
$$;
create function public.tb_batch() returns table(id uuid,recipient bigint,body text) language sql set search_path='' as $$
 with q as (select a.id from public.tb_alerts a join public.tb_members m on m.uid=a.recipient
 where m.alerts and a.sent is null and a.retry<=now() and a.tries<4 and a.created>now()-interval '1 day'
 order by a.created limit 5 for update of a skip locked)
 update public.tb_alerts a set retry=now()+interval '2 minutes',tries=tries+1 from q where q.id=a.id
 returning a.id,a.recipient,a.body
$$;
create function public.tb_events() returns trigger language plpgsql set search_path='' as $$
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
end $$;
create trigger tb_listing after update on public.tonbay_gifts for each row execute function public.tb_events();
create trigger tb_sale after insert on public.tonbay_trades for each row execute function public.tb_events();
create trigger tb_bid_notice after insert or update on public.tb_bids for each row execute function public.tb_events();
create trigger tb_topup after update on public.tonbay_topups for each row execute function public.tb_events();
create trigger tb_payment after insert or update on public.tonbay_payouts for each row execute function public.tb_events();

create function public.tb_payout(actor bigint,ref uuid,op text,proof text)
returns setof public.tonbay_payouts language plpgsql set search_path='' as $$
begin
 perform set_config('tonbay.actor',actor::text,true);
 if op='claimPayout' and actor=8176178257 then
  return query update public.tonbay_payouts set status='signing',claimed_at=now() where id=ref and status='queued' returning *;
 elsif op='declinePayout' and actor=8176178257 then
  return query update public.tonbay_payouts set status='cancelled' where id=ref and status='queued' returning *;
 elsif op='cancelWithdrawal' then
  return query update public.tonbay_payouts set status='cancelled' where id=ref and telegram_id=actor and status='queued' returning *;
 elsif op in ('verifyWithdrawal','checkPayout') and proof is not null then
  return query update public.tonbay_payouts set status='paid',tx_hash=proof where id=ref and status='signing'
   and (telegram_id=actor or actor=8176178257) returning *;
 end if;
end $$;

create function public.tb_board(period_name text,side text)
returns jsonb language sql stable set search_path='' as $$
 with legs as (
 select buyer as member,price,sold_at from public.tonbay_trades where side in ('all','buyers')
 union all select seller,price,sold_at from public.tonbay_trades where side in ('all','sellers')
 ), ranks as (
 select member,sum(price) as vol,count(*) as sales from legs
 where sold_at>=date_trunc(period_name,now(),'UTC') group by member order by vol desc,member limit 100
 )
 select coalesce(jsonb_agg(jsonb_build_object('tag',left(m.code::text,8),'nano',vol::text,'sales',sales)
 order by vol desc,member),'[]') from ranks join public.tb_members m on m.uid=member
$$;
create function public.tb_hub(person bigint)
returns jsonb language sql stable set search_path='' as $$
 select jsonb_build_object('code',m.code,'alerts',m.alerts,
 'friends',(select count(*) from public.tb_members where inviter=person),
 'earned',(select coalesce(sum(amount),0)::text from public.tb_rewards where recipient=person),
 'held',(select coalesce(sum(amount),0)::text from public.tb_bids where bidder=person and state='open' and expires>now()),
 'stars',coalesce((select jsonb_agg(gift) from public.tb_favorites where uid=person),'[]'),
 'bids',coalesce((select jsonb_agg(jsonb_build_object('id',b.id,'item',b.item,'slug',g.slug,'incoming',b.seller=person,'amount',b.amount,'expires',b.expires) order by b.created desc)
 from public.tb_bids b join public.tonbay_gifts g on g.id=b.item where (b.bidder=person or b.seller=person) and b.state='open' and b.expires>now()),'[]'))
 from public.tb_members m where m.uid=person
$$;
create function public.tb_reserves(actor bigint)
returns jsonb language sql stable set search_path='' as $$
 with sums as (select
 (select coalesce(sum(amount_nano),0) from public.tonbay_topups where tx_hash is not null) deposits,
 (select coalesce(sum(amount),0) from public.tonbay_payouts where status='paid') paid,
 (select coalesce(sum(fee),0) from public.tonbay_trades) fees,
 (select coalesce(sum(amount),0) from public.tb_rewards) rewards)
 select jsonb_build_object('liabilities',(deposits-paid-fees+rewards)::text,'net',(fees-rewards)::text,
 'rewards',rewards::text,'log',coalesce((select jsonb_agg(x) from (select at_time,actor,event,recipient,amount,ref from public.tb_log order by at_time desc limit 50)x),'[]'))
 from sums where actor=8176178257
$$;
create or replace function public.tonbay_delivery(uid bigint,item uuid,op text,ref uuid)
returns text language plpgsql security invoker set search_path='' as $$
declare g public.tonbay_gifts%rowtype;
begin
 perform set_config('tonbay.actor',uid::text,true);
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
create or replace function public.tonbay_history(uid bigint, skip_rows integer)
returns jsonb language sql stable security invoker set search_path='' as $$
 select coalesce(jsonb_agg(h order by h.at_time desc,h.id),'[]') from (
 select * from (
 select confirmed_at at_time,id,'Deposit' kind,amount_nano delta,0::bigint fee,'confirmed' status,tx_hash hash,null::text detail from public.tonbay_topups where telegram_id=uid and tx_hash is not null
 union all select earned,sale,'Referral',amount,0,'credited',null,null from public.tb_rewards where recipient=uid
 union all select created_at,id,'Withdrawal',-amount,0,status,tx_hash,destination from public.tonbay_payouts where telegram_id=uid
 union all select t.sold_at,t.offer,case when buyer=uid then 'Purchase' else 'Sale' end,
 case when buyer=uid then -t.price else t.price-t.fee end,case when seller=uid then t.fee else 0 end,'completed',null,g.slug
 from public.tonbay_trades t join public.tonbay_gifts g on g.id=t.gift_id where buyer=uid or seller=uid
 ) events order by at_time desc,id limit 20 offset skip_rows
 ) h
$$;
create or replace function public.tonbay_dashboard(actor bigint, page_no integer, payout_page integer, search_id text)
returns jsonb language sql stable security invoker set search_path='' as $$
with accounts as (
 select uid from public.tb_members union select telegram_id as uid from public.tonbay_users
 union select telegram_id from public.tonbay_topups
 union select owner_id from public.tonbay_gifts
 union select buyer from public.tonbay_trades
 union select seller from public.tonbay_trades
 union select telegram_id from public.tonbay_payouts
), filtered as (
 select uid from accounts where uid>0 and (search_id='' or uid::text=search_id)
), members as (
 select uid::text as id,public.tonbay_available(uid)::text as nano,
 (select username from public.tonbay_users where telegram_id=uid limit 1) as username,
 (select count(*) from public.tonbay_gifts where owner_id=uid and delivery<>'delivered') as gifts
 from filtered order by uid limit 20 offset page_no*20
), pending as (
 select id,telegram_id::text as requester,destination,amount::text as nano,status,created_at
 from public.tonbay_payouts where status in ('queued','signing')
 order by created_at,id limit 10 offset payout_page*10
)
select jsonb_build_object(
 'users',(select count(*) from accounts where uid>0),
 'matches',(select count(*) from filtered),
 'members',coalesce((select jsonb_agg(m) from members m),'[]'),
 'payouts',coalesce((select jsonb_agg(p) from pending p),'[]'),
 'pending',(select count(*) from public.tonbay_payouts where status in ('queued','signing')),
 'paid',(select coalesce(sum(amount),0)::text from public.tonbay_payouts where status='paid'),
 'volume',(select coalesce(sum(price),0)::text from public.tonbay_trades),
 'sales',(select count(*) from public.tonbay_trades),
 'fees',(select coalesce(sum(fee),0)::text from public.tonbay_trades),
 'deposits',(select coalesce(sum(amount_nano),0)::text from public.tonbay_topups where tx_hash is not null),
 'deliveries',(select count(*) from public.tonbay_gifts where delivery in ('requested','approved'))
) where actor=8176178257
$$;
do $$
declare f regprocedure;
begin
 for f in select oid::regprocedure from pg_proc where pronamespace='public'::regnamespace and proname in
 ('tb_join','tb_bid','tb_alert','tb_batch','tb_events','tb_payout','tb_board','tb_hub','tb_reserves') loop
  execute format('revoke all on function %s from public,anon,authenticated',f);
  execute format('grant execute on function %s to service_role',f);
 end loop;
end $$;
notify pgrst,'reload schema';
