create table public.tb_trading_control (
 singleton boolean primary key default true check(singleton),
 paused boolean not null default false,
 changed_at timestamptz not null default now()
);
insert into public.tb_trading_control(singleton) values(true);
alter table public.tb_trading_control enable row level security;
revoke all on public.tb_trading_control from public,anon,authenticated;
grant select,update on public.tb_trading_control to service_role;
create function public.tb_set_trading_pause(actor bigint, stop boolean)
returns boolean language plpgsql security invoker set search_path='' as $$
begin
 if actor is distinct from 8176178257 or stop is null then raise exception 'Forbidden'; end if;
 update public.tb_trading_control set paused=stop,changed_at=now() where singleton;
 insert into public.tb_log(actor,event) values(tb_set_trading_pause.actor,case when stop then 'trade.paused' else 'trade.resumed' end);
 return stop;
end $$;
create function public.tb_guard_trade() returns trigger language plpgsql security invoker set search_path='' as $$
declare stopped boolean;
begin
 select paused into stopped from public.tb_trading_control where singleton for share;
 if stopped is distinct from false then raise exception 'Trading paused'; end if;
 return new;
end $$;
create trigger tb_pause_sales before insert on public.tonbay_trades for each row execute function public.tb_guard_trade();
create trigger tb_pause_new_bids before insert on public.tb_bids for each row execute function public.tb_guard_trade();
create trigger tb_pause_listing before update of offer on public.tonbay_gifts for each row
when (new.offer is not null and new.offer is distinct from old.offer)
execute function public.tb_guard_trade();
revoke all on function public.tb_set_trading_pause(bigint,boolean),public.tb_guard_trade() from public,anon,authenticated;
grant execute on function public.tb_set_trading_pause(bigint,boolean),public.tb_guard_trade() to service_role;

-- The channel, prize and cohort are managed by the verified custodian only.
create table public.tb_beta(
 uid bigint primary key check(uid>0), applied timestamptz, admitted boolean not null default false,
 points integer not null default 0 check(points>=0), last_daily date, last_quiz date,
 feedback text, submitted timestamptz
);
create table public.tb_campaign(
 singleton boolean primary key default true check(singleton), channel text, announcement text,
 prize text, closing timestamptz, winner bigint, round_id uuid
);
insert into public.tb_campaign(singleton) values(true);
create table public.tb_entries(
 round_id uuid, person_id bigint not null, primary key(round_id,person_id)
);
create table public.tb_deals(
 id uuid primary key default gen_random_uuid(), item uuid not null references public.tonbay_gifts,
 seller bigint not null, kind text not null check(kind in ('auction','swap')),
 wanted uuid references public.tonbay_gifts, amount bigint check(amount between 1 and 10000000000000),
 leader bigint check(leader<>seller), ends timestamptz not null default now()+interval '24 hours',
 state text not null default 'open' check(state in ('open','cancelled','expired','complete')),
 check((kind='auction' and amount is not null and wanted is null) or
       (kind='swap' and wanted is not null and wanted<>item and amount is null and leader is null))
);
create unique index tb_one_deal on public.tb_deals(item) where state='open';
create index tb_wanted on public.tb_deals(wanted) where wanted is not null;
do $$
declare t text;
begin
 foreach t in array array['tb_beta','tb_deals','tb_campaign','tb_entries'] loop
  execute format('alter table public.%I enable row level security',t);
  execute format('revoke all on public.%I from public,anon,authenticated,service_role',t);
  execute format('grant select,insert,update on public.%I to service_role',t);
 end loop;
end $$;

-- A winning bid gives the buyer one hour to confirm. No hold, auto-debit or on-chain transfer.
create view public.tb_live_deals with (security_invoker=true) as
 select * from public.tb_deals where state='open' and
 ends + case when leader is null then interval '0' else interval '1 hour' end > now();
revoke all on public.tb_live_deals from public,anon,authenticated;
grant select on public.tb_live_deals to service_role;
create function public.tb_guard_deal() returns trigger language plpgsql security invoker set search_path='' as $$
begin
 if exists(select from public.tb_live_deals where item=old.id) then
   raise exception 'Gift committed to a deal';
 end if;
 return new;
end $$;
create trigger tb_protect_deal before update of offer,owner_id,delivery on public.tonbay_gifts
 for each row when (old.offer is distinct from new.offer or old.owner_id<>new.owner_id or old.delivery<>new.delivery)
 execute function public.tb_guard_deal();

create function public.tb_club(person bigint,op text,p jsonb) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare
 admin boolean:=person=8176178257;
 today date:=(now() at time zone 'utc')::date;
 club public.tb_beta%rowtype;
 campaign public.tb_campaign%rowtype;
 stats jsonb; msg text:=btrim(p->>'text'); target bigint;
begin
 if person is null or person<=0 then raise exception 'Unauthorized'; end if;
 if op<>'read' then
   insert into public.tb_beta(uid) values(person) on conflict do nothing;
 end if;
 if op='apply' and not admin then
   update public.tb_beta set applied=coalesce(applied,now()) where uid=person;
 elsif op='feedback' and length(msg) between 3 and 600 then
   update public.tb_beta set feedback=msg,submitted=now() where uid=person;
 elsif op='daily' then
   update public.tb_beta set last_daily=today,points=points+10 where uid=person and last_daily is distinct from today;
 elsif op='quiz' and p->>'answer'='storage' then
   update public.tb_beta set last_quiz=today,points=points+5 where uid=person and last_quiz is distinct from today;
 elsif op='enter' then
   select * into campaign from public.tb_campaign for update;
   if admin or campaign.closing is null or campaign.closing<=now() or campaign.round_id is distinct from (p->>'round')::uuid or
     not exists(select from public.tb_beta where uid=person and admitted) then
     return jsonb_build_object('error','This draw is unavailable.');
   end if;
   insert into public.tb_entries values(campaign.round_id,person) on conflict do nothing;
 elsif admin and op in ('admit','publish','start','draw') then
   select * into campaign from public.tb_campaign for update;
   if op='admit' then
     target:=(p->>'target')::bigint;
     if (select count(*) from public.tb_beta where admitted)>=20 then return jsonb_build_object('error','All 20 places are filled.'); end if;
     update public.tb_beta set admitted=true where uid=target and applied is not null and not admitted;
     if not found then return jsonb_build_object('error','Refresh the waiting list.'); end if;
   elsif op='publish' then
     if length(msg)>320 or coalesce(p->>'channel','')!~ '^([a-zA-Z][a-zA-Z0-9_]{4,31})?$' then return jsonb_build_object('error','Check channel and message.'); end if;
     update public.tb_campaign set channel=nullif(p->>'channel',''),announcement=nullif(msg,'');
   elsif op='start' then
     if msg is null or length(msg) not between 3 and 120 or
       (campaign.round_id is not null and campaign.winner is null and
        (campaign.closing>now() or exists(select from public.tb_entries where round_id=campaign.round_id))) then
       return jsonb_build_object('error','Check the prize and finish any previous draw.');
     end if;
     update public.tb_campaign set prize=msg,closing=now()+interval '7 days',winner=null,round_id=gen_random_uuid();
   else
     if campaign.closing is null or campaign.closing>now() or campaign.winner is not null then
       return jsonb_build_object('error','Draw is unavailable.');
     end if;
     select person_id into target from public.tb_entries where round_id=campaign.round_id order by gen_random_uuid() limit 1;
     if target is null then return jsonb_build_object('error','No entries. You can start another round.'); end if;
     update public.tb_campaign set winner=target;
   end if;
   insert into public.tb_log(actor,event,recipient) values(person,'beta.'||op,target);
 elsif op<>'read' or op is null then return jsonb_build_object('error','Invalid selection.'); end if;

 select * into club from public.tb_beta where uid=person;
 select * into campaign from public.tb_campaign;
 if admin then
  stats:=jsonb_build_object('members',(select count(*) from public.tb_members),'sales',(select count(*) from public.tonbay_trades),
   'admitted',(select count(*) from public.tb_beta where admitted),
   'waiting',(select jsonb_agg(uid order by applied) from (select uid,applied from public.tb_beta where applied is not null and not admitted order by applied limit 20) w),
   'inbox',(select jsonb_agg(f) from (select uid,feedback,submitted from public.tb_beta where submitted is not null order by submitted desc limit 20) f),
   'winner',campaign.winner);
 end if;
 return jsonb_build_object('admin',stats,'points',coalesce(club.points,0),'daily',today=club.last_daily,'quiz',today=club.last_quiz,
   'admitted',admin or coalesce(club.admitted,false),'applied',club.applied is not null,'feedback',club.feedback,
   'channel',campaign.channel,'announcement',campaign.announcement,'prize',campaign.prize,'closing',campaign.closing,
   'round',campaign.round_id,'open',campaign.closing>now(),'drawn',campaign.winner is not null,'won',campaign.winner=person,
   'entered',exists(select from public.tb_entries where person_id=person and round_id=campaign.round_id),
   'entries',(select count(*) from public.tb_entries where round_id=campaign.round_id),
   'watches',(select jsonb_agg(jsonb_build_object('collection',collection,'target',target_price)) from
     (select collection,w.target target_price from public.tb_watches w where w.person=tb_club.person) q));
end $$;

create function public.tb_deal(person bigint,op text,p jsonb) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare
 d public.tb_deals%rowtype;
 g public.tonbay_gifts%rowtype;
 other public.tonbay_gifts%rowtype;
 token uuid:=(p->>'id')::uuid; wanted_id uuid:=(p->>'wanted')::uuid;
 price_nano bigint:=(p->>'nano')::bigint;
 blocked boolean;
 stale jsonb:='{"error":"Deal changed or unavailable. Refresh and check Storage."}';
begin
 if person is null or person<=0 or (person<>8176178257 and not exists(select from public.tb_beta where uid=person and admitted)) then
   return jsonb_build_object('error','Closed beta only.');
 end if;
 if op='deals' then
   return jsonb_build_object('deals',coalesce((select jsonb_agg(info order by deadline) from (
     select d1.ends deadline,jsonb_build_object('id',d1.id,'item',d1.item,'slug',a.slug,'traits',a.traits,'kind',d1.kind,
       'wanted',b.slug,'wantedId',d1.wanted,'amount',d1.amount::text,'mine',d1.seller=person,'leading',d1.leader=person,
       'hasBid',d1.leader is not null,'ends',d1.ends,'ended',d1.ends<=now(),'canSwap',b.owner_id=person and b.delivery='stored' and b.offer is null) info
     from public.tb_live_deals d1 join public.tonbay_gifts a on a.id=d1.item left join public.tonbay_gifts b on b.id=d1.wanted
   ) cards),'[]'::jsonb),
   'available',coalesce((select jsonb_agg(jsonb_build_object('id',a.id,'slug',a.slug) order by a.slug)
     from public.tonbay_gifts a where a.owner_id=person and a.delivery='stored' and a.offer is null
     and not exists(select from public.tb_live_deals l where l.item=a.id)),'[]'::jsonb));
 end if;
 perform pg_advisory_xact_lock(person);
 if op<>'cancelDeal' then
   select paused into blocked from public.tb_trading_control where singleton for share;
   if blocked is distinct from false then return jsonb_build_object('error','Trading is paused.'); end if;
 end if;
 if op in ('auction','swap') then
   select * into g from public.tonbay_gifts where id=token and owner_id=person and delivery='stored' and offer is null for update;
   if not found or exists(select from public.tb_live_deals where item=token) then return stale; end if;
   if (select count(*) from public.tb_live_deals where seller=person)>=5 then return jsonb_build_object('error','Limit of 5 open deals.'); end if;
   if op='swap' then
     if not exists(select from public.tonbay_gifts where id=wanted_id and owner_id<>person and delivery='stored' and offer is null) then return stale; end if;
     price_nano:=null;
   else
     if price_nano is null or price_nano not between 1 and 10000000000000 then return stale; end if;
     wanted_id:=null;
   end if;
   update public.tb_deals set state='expired' where item=token and state='open';
   insert into public.tb_deals(item,seller,kind,wanted,amount) values(token,person,op,wanted_id,price_nano) returning * into d;
 else
   select * into d from public.tb_deals where id=token and state='open' for update;
   if not found or not exists(select from public.tb_live_deals where id=token) then return stale; end if;
   if op='cancelDeal' and d.seller=person and d.leader is null then
     update public.tb_deals set state='cancelled' where id=token;
   elsif op='raise' and d.kind='auction' and d.ends>now() and person<>d.seller and d.leader is distinct from person and
       price_nano between d.amount+(case when d.leader is null then 0 else 1 end) and 10000000000000 then
     if public.tonbay_available(person)<price_nano then return jsonb_build_object('error','Insufficient available TON.'); end if;
     update public.tb_deals set amount=price_nano,leader=person where id=token;
   elsif op in ('win','acceptSwap') and d.seller<>person then
     perform id from public.tonbay_gifts where id in (d.item,d.wanted) order by id for update;
     select * into g from public.tonbay_gifts where id=d.item and owner_id=d.seller and delivery='stored' and offer is null;
     if not found then return stale; end if;
     if op='win' and d.kind='auction' and d.leader=person and d.ends<=now() and d.amount=price_nano then
       if public.tonbay_available(person)<d.amount then return jsonb_build_object('error','Insufficient available TON.'); end if;
       insert into public.tonbay_trades(offer,gift_id,buyer,seller,price,fee)
         values(d.id,g.id,person,d.seller,d.amount,(d.amount*public.tb_fee_bps(d.seller))/10000);
     elsif op='acceptSwap' and d.kind='swap' and d.wanted=wanted_id then
       select * into other from public.tonbay_gifts where id=d.wanted and owner_id=person and delivery='stored' and offer is null;
       if not found or exists(select from public.tb_live_deals where item=d.wanted) then return stale; end if;
       update public.tonbay_gifts set owner_id=d.seller where id=d.wanted;
       perform public.tb_alert(d.seller,'Swap complete · received '||other.slug||' for '||g.slug);
     else return stale; end if;
     update public.tb_deals set state='complete' where id=token;
     update public.tonbay_gifts set owner_id=person where id=g.id;
   else return stale; end if;
 end if;
 insert into public.tb_log(actor,event,ref,amount,recipient) values(person,'deal.'||op,d.id,price_nano,d.seller);
 return jsonb_build_object('result','ok');
end $$;

revoke all on function public.tb_guard_deal(),public.tb_club(bigint,text,jsonb),public.tb_deal(bigint,text,jsonb) from public,anon,authenticated;
grant execute on function public.tb_guard_deal(),public.tb_club(bigint,text,jsonb),public.tb_deal(bigint,text,jsonb) to service_role;

notify pgrst,'reload schema';
