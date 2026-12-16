-- Apply after support-v1.sql and gembay_bot. No wallet balances are edited.
create table public.gb_shields (
 uid bigint primary key check(uid>0), started timestamptz not null, until_at timestamptz not null
);
alter table public.gb_shields enable row level security;
revoke all on public.gb_shields from public,anon,authenticated,service_role;
grant select,insert,update on public.gb_shields to service_role;

create index gb_shield_expiry on public.gb_shields(until_at);
create index gb_recent_recipient on public.tb_log(recipient,at_time desc);
create index gb_recent_buyer on public.tb_log(actor,at_time desc) where event='sale';
create view public.gb_open_listings with(security_invoker=true) as
 select g.id,g.slug,g.offer,g.price,g.delivery,g.request_id,g.traits,g.owner_id
 from public.tonbay_gifts g where g.offer is not null and g.delivery='stored'
 and not exists(select from public.gb_shields s where s.uid=g.owner_id and s.until_at>now());
revoke all on public.gb_open_listings from public,anon,authenticated;
grant select on public.gb_open_listings to service_role;

-- Serialize activation against every affected mutation, including both sides of
-- a sale. Cancellation and reconciliation of an already sent payment stay open.
create function public.gb_assert_open(person bigint) returns void language plpgsql
security invoker set search_path='' as $$
begin
 perform pg_advisory_xact_lock_shared(hashtextextended('gb-shield:'||person,0));
 if exists(select from public.gb_shields where uid=person and until_at>clock_timestamp()) then
  raise exception using errcode='GB423',message='GemBay protection lock';
 end if;
end $$;

create function public.gb_enforce_shield() returns trigger language plpgsql
security invoker set search_path='' as $$
begin
 case tg_table_name
 when 'tonbay_gifts' then
  if new.owner_id<>old.owner_id or (new.offer is not null and new.offer is distinct from old.offer)
   or (new.delivery<>old.delivery and new.delivery in ('requested','approved')) then
   perform public.gb_assert_open(old.owner_id);
  end if;
 when 'tonbay_trades' then
  perform public.gb_assert_open(new.buyer);
  perform public.gb_assert_open(new.seller);
 when 'tonbay_payouts' then
  if new.status in ('queued','signing') then perform public.gb_assert_open(new.telegram_id); end if;
 when 'tb_bids' then
  perform public.gb_assert_open(new.bidder);
  perform public.gb_assert_open(new.seller);
 when 'tb_deals' then
  perform public.gb_assert_open(new.seller);
  if new.leader is not null then perform public.gb_assert_open(new.leader); end if;
 when 'tb_prize_hold' then perform public.gb_assert_open(new.sponsor);
 end case;
 return new;
end $$;
create trigger gb_guard_gift before update of owner_id,offer,delivery on public.tonbay_gifts for each row execute function public.gb_enforce_shield();
create trigger gb_guard_trade before insert on public.tonbay_trades for each row execute function public.gb_enforce_shield();
create trigger gb_guard_ton before insert or update of status on public.tonbay_payouts for each row execute function public.gb_enforce_shield();
create trigger gb_guard_bid before insert on public.tb_bids for each row execute function public.gb_enforce_shield();
create trigger gb_guard_deal before insert or update of leader on public.tb_deals for each row execute function public.gb_enforce_shield();
create trigger gb_guard_prize before insert on public.tb_prize_hold for each row execute function public.gb_enforce_shield();

create function public.gb_security(person bigint, activate boolean) returns jsonb language plpgsql
security invoker set search_path='' as $$
declare ts timestamptz:=clock_timestamp(); deadline timestamptz;
begin
 if person is null or person<=0 then raise exception 'Invalid user'; end if;
 if activate then
  perform pg_advisory_xact_lock(hashtextextended('gb-shield:'||person,0));
  insert into public.gb_shields values(person,ts,ts+interval '24 hours')
  on conflict(uid) do update set started=excluded.started,until_at=excluded.until_at
   where public.gb_shields.until_at<=ts;
  if found then
   insert into public.tb_log(actor,event,recipient) values(person,'security.lock',person);
   perform public.tb_alert(person,'Security lock active for 24 hours. New trades and withdrawals are blocked.');
  end if;
 end if;
 select until_at into deadline from public.gb_shields where uid=person and until_at>ts;
 return jsonb_build_object('until',deadline,'now',ts,
  'pendingTon',(select count(*) from public.tonbay_payouts where telegram_id=person and status='queued'),
  'pendingGifts',(select count(*) from public.tonbay_gifts where owner_id=person and delivery='requested'),
  'processing',(select count(*) from public.tonbay_gifts where owner_id=person and delivery='approved')+
               (select count(*) from public.tonbay_payouts where telegram_id=person and status='signing'),
  'events',(select coalesce(jsonb_agg(jsonb_build_object('kind',event,'at',at_time,'amount',amount::text) order by at_time desc),'[]')
    from (select case when event='sale' then case when actor=person then 'purchase' else 'sale' end else event end event,at_time,amount
     from public.tb_log where (recipient=person or (actor=person and event='sale')) and
     (event in ('security.lock','sale') or event like 'gift.%' or event like 'payout.%') order by at_time desc limit 20) x));
end $$;

-- Production support v1 stores only the most recent answer. Keep that projection
-- for older clients and retain the conversation in chronological order.
alter table public.gb_support_tickets
 add column priority text not null default 'normal' check(priority in ('normal','high','urgent')),
 add column unread boolean not null default true,
 add column updated timestamptz not null default now(),
 add column revision integer not null default 0;
update public.gb_support_tickets set updated=coalesce(answered_at,created), unread=(status='open'),
 priority=case when category='security' then 'urgent' when category='ton' then 'high' else 'normal' end;
alter table public.gb_support_tickets add column priority_rank smallint
 generated always as (case priority when 'urgent' then 2 when 'high' then 1 else 0 end) stored;
create index gb_support_queue on public.gb_support_tickets(status,priority_rank desc,unread desc,updated desc,id desc);
create table public.gb_support_messages(
 id bigint generated always as identity primary key,ticket uuid not null references public.gb_support_tickets(id),
 sender text not null check(sender in ('customer','support')),body text not null check(length(body) between 1 and 3000),
 created timestamptz not null default now(),event_key text unique
);
create index gb_messages_by_ticket on public.gb_support_messages(ticket,id desc);
create table public.gb_support_audit(
 id bigint generated always as identity primary key,ticket uuid not null references public.gb_support_tickets(id),
 action text not null,actor bigint,created timestamptz not null default now()
);
create index gb_audit_by_ticket on public.gb_support_audit(ticket,id desc);
alter table public.gb_support_messages enable row level security;
alter table public.gb_support_audit enable row level security;
revoke all on public.gb_support_messages,public.gb_support_audit from public,anon,authenticated,service_role;
grant select,insert on public.gb_support_messages,public.gb_support_audit to service_role;
grant update(priority,unread,updated,revision) on public.gb_support_tickets to service_role;
insert into public.gb_support_messages(ticket,sender,body,created)
 select id,'customer',coalesce(nullif(body,''),'[Screenshot]'),created from public.gb_support_tickets;
insert into public.gb_support_messages(ticket,sender,body,created)
 select id,'support',answer,coalesce(answered_at,created) from public.gb_support_tickets where length(answer)>0;

create function public.gb_support_initial() returns trigger language plpgsql security invoker set search_path='' as $$
begin
 insert into public.gb_support_messages(ticket,sender,body,created)
 values(new.id,'customer',coalesce(nullif(new.body,''),'[Screenshot]'),new.created);
 update public.gb_support_tickets set priority=case when category='security' then 'urgent' when category='ton' then 'high' else 'normal' end where id=new.id;
 return new;
end $$;
create trigger gb_support_first after insert on public.gb_support_tickets for each row execute function public.gb_support_initial();

-- In-app text tickets share the bot's quota and initial-message trigger.
-- Telegram event IDs and client request IDs are separate namespaces.
alter table public.gb_support_tickets alter column event_id drop not null,
 add column client_request uuid,
 add constraint gb_ticket_source check((event_id is null)<>(client_request is null)),
 add constraint gb_ticket_app_once unique(uid,client_request);
create function public.gb_support_open(person bigint,topic text,details text,nonce uuid)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare key uuid;
begin
 if person is null or person<=0 or nonce is null or topic is null or topic not in ('security','trade','ton','gift','bug')
   or details is null or length(btrim(details)) not between 1 and 3000 then
  return jsonb_build_object('error','Invalid ticket.');
 end if;
 perform pg_advisory_xact_lock(person);
 select id into key from public.gb_support_tickets where uid=person and client_request=nonce;
 if found then return jsonb_build_object('id',key,'duplicate',true); end if;
 if (select count(*) from public.gb_support_tickets where uid=person and created>now()-interval '1 day')>=5 then
  return jsonb_build_object('error','Daily ticket limit reached.');
 end if;
 insert into public.gb_support_tickets(uid,category,body,client_request) values(person,topic,btrim(details),nonce) returning id into key;
 return jsonb_build_object('id',key);
end $$;
revoke all on function public.gb_support_open(bigint,text,text,uuid) from public,anon,authenticated;
grant execute on function public.gb_support_open(bigint,text,text,uuid) to service_role;

-- The support API authenticates the operator using its separate configured ID.
create function public.gb_support_change(person bigint, item uuid, op text, details text, event_key text, expected integer)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare t public.gb_support_tickets%rowtype; k text:=$5; msg text:=btrim(details);
begin
 if person is null or person<=0 then raise exception 'Invalid user'; end if;
 select * into t from public.gb_support_tickets where id=item for update;
 if not found or (op='followup' and person<>t.uid) then return jsonb_build_object('error','Ticket unavailable.'); end if;
 if op in ('followup','reply') and exists(select from public.gb_support_messages m where m.event_key=k) then
  return jsonb_build_object('duplicate',true,'revision',t.revision);
 end if;
 if expected is not null and t.revision<>expected then return jsonb_build_object('error','Ticket changed. Reopen it before continuing.'); end if;
 if op='read' then
  update public.gb_support_tickets set unread=false where id=item and unread;
  return jsonb_build_object('ok',true);
 elsif op='reopen' and t.status='closed' then
  update public.gb_support_tickets set status='open',unread=true where id=item;
 elsif t.status='closed' then return jsonb_build_object('error','Ticket closed.');
 elsif op='close' then
  update public.gb_support_tickets set status='closed',unread=false where id=item;
 elsif op='priority' and details in ('normal','high','urgent') then
  update public.gb_support_tickets set priority=details where id=item;
 elsif op in ('reply','followup') and length(msg) between 1 and 3000 and length(k) between 1 and 128 then
  if op='followup' and (select count(*) from public.gb_support_messages where ticket=item and sender='customer'
    and created>now()-interval '1 hour')>=20 then return jsonb_build_object('error','Hourly message limit reached.'); end if;
  insert into public.gb_support_messages(ticket,sender,body,event_key)
   values(item,case when op='reply' then 'support' else 'customer' end,msg,k) on conflict do nothing;
  if not found then return jsonb_build_object('duplicate',true,'revision',t.revision); end if;
  if op='reply' then
   update public.gb_support_tickets set answer=msg,answered_at=now(),status='answered',unread=false where id=item;
  else
   update public.gb_support_tickets set status='open',unread=true where id=item;
  end if;
 else return jsonb_build_object('error','Invalid action.'); end if;
 update public.gb_support_tickets set updated=clock_timestamp(),revision=revision+1 where id=item;
 insert into public.gb_support_audit(ticket,action,actor) values(item,case when op='priority' then op||':'||details else op end,person);
 return jsonb_build_object('ok',true,'revision',t.revision+1);
end $$;
revoke all on function public.gb_assert_open(bigint),public.gb_enforce_shield(),public.gb_security(bigint,boolean),
 public.gb_support_initial(),public.gb_support_change(bigint,uuid,text,text,text,integer) from public,anon,authenticated;
grant execute on function public.gb_assert_open(bigint),public.gb_enforce_shield(),public.gb_security(bigint,boolean),
 public.gb_support_initial(),public.gb_support_change(bigint,uuid,text,text,text,integer) to service_role;
notify pgrst,'reload schema';
