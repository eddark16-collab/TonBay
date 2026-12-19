-- Admin Pro reports and explicit operator actions. No automatic award, restriction or send.
create table public.gb_admin_pro_audit(
 id uuid primary key default gen_random_uuid(),
 actor bigint not null,event text not null,target text,ref uuid,reason text,
 created timestamptz not null default now()
);
create index gb_admin_pro_audit_created on public.gb_admin_pro_audit(created desc,id desc);
create table public.gb_admin_pro_draft(
 id uuid primary key, target bigint check(target>0),body text not null check(length(body) between 1 and 3000),
 created timestamptz not null default now(),decided timestamptz,preview_count bigint not null check(preview_count>=0)
);
alter table public.gb_admin_pro_audit enable row level security;
alter table public.gb_admin_pro_draft enable row level security;
revoke all on public.gb_admin_pro_audit,public.gb_admin_pro_draft from public,anon,authenticated,service_role;
grant select,insert on public.gb_admin_pro_audit to service_role;
grant select,insert,update on public.gb_admin_pro_draft to service_role;

create function public.gb_admin_pro_report(actor bigint, section text, params jsonb default '{}'::jsonb)
returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare days integer; today date:=(now() at time zone 'UTC')::date; first_day date; last_day date;
 page_no integer; search_term text; state_filter text; target_id bigint; item_id uuid; result jsonb;
begin
 if actor is distinct from 8176178257 then raise exception 'Forbidden'; end if;
 if section='dashboard' then
  days:=coalesce((params->>'days')::integer,7);
  if days not in (7,30,90) then raise exception 'Invalid period';end if;
  first_day:=today-days+1;
  return jsonb_build_object('checked',now(),'days',days,
   'registered',(select count(*) from public.tb_members),
   'recentActors',(select count(distinct l.actor) from public.gb_api_limits l where l.minute_at>=now()-interval '5 minutes'),
   'activeListings',(select count(*) from public.tonbay_gifts where delivery='stored' and offer is not null),
   'storedGifts',(select count(*) from public.tonbay_gifts where delivery<>'delivered'),
   'pendingPayouts',(select count(*) from public.tonbay_payouts where status in ('queued','signing')),
   'pendingTransfers',(select count(*) from public.tonbay_gifts where delivery in ('requested','approved')),
   'daily',(select coalesce(jsonb_agg(to_jsonb(x) order by x.day),'[]'::jsonb) from (
    select d.day,coalesce(t.sales,0) sales,coalesce(t.volume,0)::text volume,coalesce(t.fees,0)::text fees,
     coalesce(r.rewards,0)::text rewards,(coalesce(t.fees,0)-coalesce(r.rewards,0))::text net,
     coalesce(m.registrations,0) registrations,coalesce(i.deposits,0)::text deposits,coalesce(o.paid,0)::text paid
    from (select generate_series(first_day::timestamp,today::timestamp,interval '1 day')::date as day)d
    left join (select (sold_at at time zone 'UTC')::date as day,count(*) sales,sum(price) volume,sum(fee) fees from public.tonbay_trades where sold_at>=first_day::timestamp at time zone 'UTC' group by 1)t using(day)
    left join (select (earned at time zone 'UTC')::date as day,sum(amount) rewards from public.tb_rewards where earned>=first_day::timestamp at time zone 'UTC' group by 1)r using(day)
    left join (select (joined at time zone 'UTC')::date as day,count(*) registrations from public.tb_members where joined>=first_day::timestamp at time zone 'UTC' group by 1)m using(day)
    left join (select (confirmed_at at time zone 'UTC')::date as day,sum(amount_nano) deposits from public.tonbay_topups where tx_hash is not null and confirmed_at>=first_day::timestamp at time zone 'UTC' group by 1)i using(day)
    left join (select (created_at at time zone 'UTC')::date as day,sum(amount) paid from public.tonbay_payouts where status='paid' and created_at>=first_day::timestamp at time zone 'UTC' group by 1)o using(day)
   )x));
 elsif section='gifts' then
  page_no:=coalesce((params->>'page')::integer,0);search_term:=coalesce(params->>'search','');state_filter:=coalesce(params->>'state','all');
  if page_no<0 or page_no>10000 or length(search_term)>100 or state_filter not in ('all','listed','stored','requested','approved','delivered') then raise exception 'Invalid filters';end if;
  return jsonb_build_object('page',page_no,'rows',coalesce((select jsonb_agg(to_jsonb(x) order by x.slug,x.id) from (
    select id,slug,owner_id::text owner,case when delivery='stored' and offer is not null then 'listed' else delivery end state,price::text price
    from public.tonbay_gifts
    where (search_term='' or position(lower(search_term) in lower(slug))>0 or owner_id::text=search_term)
    and (state_filter='all' or (case when delivery='stored' and offer is not null then 'listed' else delivery end)=state_filter)
    order by slug,id limit 21 offset page_no*20
  )x),'[]'::jsonb));
 elsif section='gift' then
  item_id:=(params->>'id')::uuid;
  return (select jsonb_build_object('id',g.id,'slug',g.slug,'owner',g.owner_id::text,'state',case when g.delivery='stored' and g.offer is not null then 'listed' else g.delivery end,'price',g.price::text,
   'sales',coalesce((select jsonb_agg(to_jsonb(x) order by x.at desc,x.offer) from (select offer,sold_at as at,buyer::text buyer,seller::text seller,price::text price,fee::text fee from public.tonbay_trades where gift_id=g.id order by sold_at desc,offer limit 20)x),'[]'::jsonb))
   from public.tonbay_gifts g where g.id=item_id);
 elsif section='referrals' then
  first_day:=coalesce((params->>'from')::date,today-6);last_day:=coalesce((params->>'to')::date,today+1);
  return public.gb_protection_report(actor,first_day,last_day);
 elsif section='health' then
  return jsonb_build_object('checked',now(),
   'signals',public.gb_ops_report(actor),
   'reserve',(select jsonb_build_object('checked',checked,'state',status) from public.tb_reserve_check where singleton),
   'payout',(select jsonb_build_object('checked',checked,'state',state) from public.gb_auto_monitor where singleton),
   'autoEnabled',(select enabled from public.gb_auto_payout_config where singleton),
   'channel',(select jsonb_build_object('checked',checked,'enabled',enabled,'canPost',can_post) from public.gb_channel where singleton),
   'lastBotUpdate',(select max(received) from public.gb_bot_updates),
   'trading',(select jsonb_build_object('paused',paused,'changed',changed_at) from public.tb_trading_control where singleton));
 elsif section='notifications' then
  return jsonb_build_object('subscribers',(select count(*) from public.gb_subscriptions),
   'queue',coalesce((select jsonb_agg(to_jsonb(x) order by x.state) from (select state,count(*) count from public.gb_queue where kind='broadcast' group by state)x),'[]'::jsonb),
   'drafts',coalesce((select jsonb_agg(to_jsonb(x) order by x.created desc) from (select id,target::text target,created,decided,preview_count from public.gb_admin_pro_draft order by created desc limit 10)x),'[]'::jsonb));
 elsif section='giveaway' then
  return (select jsonb_build_object('prize',prize,'closing',closing,'winner',winner::text,'entries',(select count(*) from public.tb_entries where round_id=c.round_id)) from public.tb_campaign c where singleton);
 elsif section='audit' then
  return jsonb_build_object(
   'admin',coalesce((select jsonb_agg(to_jsonb(x) order by x.created desc,x.id) from (select id,event,target,ref,reason,created from public.gb_admin_pro_audit order by created desc,id desc limit 50)x),'[]'::jsonb),
   'ledger',coalesce((select jsonb_agg(to_jsonb(x) order by x.created desc,x.id) from (select id,event,recipient::text target,at_time created from public.tb_log where tb_log.actor=8176178257 order by at_time desc,id desc limit 30)x),'[]'::jsonb),
   'support',coalesce((select jsonb_agg(to_jsonb(x) order by x.created desc,x.id) from (select id::text id,action event,ticket::text target,created from public.gb_support_audit where gb_support_audit.actor=8176178257 order by created desc,id desc limit 30)x),'[]'::jsonb));
 elsif section='user' then
  target_id:=(params->>'target')::bigint;
  if target_id<=0 then raise exception 'Invalid account';end if;
  return jsonb_build_object('feeBps',public.tb_fee_bps(target_id),
   'listedAsk',(select coalesce(sum(price),0)::text from public.tonbay_gifts where owner_id=target_id and delivery='stored' and offer is not null),
   'listedCount',(select count(*) from public.tonbay_gifts where owner_id=target_id and delivery='stored' and offer is not null),
   'lastApiActivity',(select max(minute_at) from public.gb_api_limits where gb_api_limits.actor=target_id),
   'shieldUntil',(select until_at from public.gb_shields where uid=target_id and until_at>now()),
   'news',exists(select from public.gb_subscriptions where uid=target_id));
 end if;
 raise exception 'Invalid report';
end $$;

create function public.gb_admin_pro_action(actor bigint, operation text, params jsonb)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare d public.gb_admin_pro_draft%rowtype; target_id bigint; nonce uuid; message_text text; rationale text; n bigint; stamp timestamptz:=clock_timestamp();
begin
 if actor is distinct from 8176178257 then raise exception 'Forbidden'; end if;
 if operation='draft' then
  nonce:=(params->>'id')::uuid;message_text:=btrim(params->>'text');target_id:=nullif(params->>'target','')::bigint;
  if nonce is null or message_text is null or length(message_text) not between 1 and 3000 or (target_id is not null and target_id<=0) then raise exception 'Invalid draft';end if;
  perform pg_advisory_xact_lock(271881,23012);
  if (select count(*) from public.gb_admin_pro_draft where created>stamp-interval '1 hour')>=20 then raise exception 'Draft limit';end if;
  select count(*) into n from public.gb_subscriptions where (target_id is null or uid=target_id) and opted_at<=stamp;
  insert into public.gb_admin_pro_draft(id,target,body,created,preview_count) values(nonce,target_id,message_text,stamp,n);
  insert into public.gb_admin_pro_audit(actor,event,target,ref) values(actor,'news.draft',coalesce(target_id::text,'all opted-in'),nonce);
  return jsonb_build_object('id',nonce,'text',message_text,'count',n,'expires',stamp+interval '15 minutes');
 elsif operation in ('confirm','cancel') then
  nonce:=(params->>'id')::uuid;
  if operation='confirm' and params->>'confirmation' is distinct from 'SEND' then raise exception 'Confirmation required';end if;
  select * into d from public.gb_admin_pro_draft where id=nonce for update;
  if not found or d.decided is not null or d.created<=stamp-interval '15 minutes' then return jsonb_build_object('expired',true);end if;
  if operation='cancel' then
   update public.gb_admin_pro_draft set decided=stamp where id=nonce;
   insert into public.gb_admin_pro_audit(actor,event,target,ref) values(actor,'news.cancel',coalesce(d.target::text,'all opted-in'),nonce);
   return jsonb_build_object('cancelled',true);
  end if;
  -- Same queue as the existing bot; sender rechecks consent at delivery.
  -- Freeze eligibility to consent existing when the preview was created.
  select count(*) into n from public.gb_subscriptions where opted_at<=d.created and (d.target is null or uid=d.target);
  if n>d.preview_count then raise exception 'Audience changed; make a new preview';end if;
  insert into public.gb_drafts(id,body,created,decided,approved) values(d.id,d.body,d.created,stamp,true);
  insert into public.gb_queue(kind,ref,recipient)
    select 'broadcast',d.id::text,uid from public.gb_subscriptions where opted_at<=d.created and (d.target is null or uid=d.target);
  get diagnostics n=row_count;
  if n>d.preview_count then raise exception 'Audience changed; make a new preview';end if;
  update public.gb_admin_pro_draft set decided=stamp where id=nonce;
  insert into public.gb_admin_pro_audit(actor,event,target,ref) values(actor,'news.queued',coalesce(d.target::text,'all opted-in'),nonce);
  return jsonb_build_object('queued',n);
 elsif operation='lock' then
  target_id:=(params->>'target')::bigint;rationale:=btrim(params->>'reason');
  if target_id is null or target_id<=0 or target_id=actor or params->>'confirmation' is distinct from target_id::text or rationale is null or length(rationale) not between 10 and 300 then raise exception 'Invalid security lock';end if;
  if not exists(select from public.tonbay_users where telegram_id=target_id) and not exists(select from public.tb_members where uid=target_id) then raise exception 'Unknown account';end if;
  perform pg_advisory_xact_lock(hashtextextended('gb-shield:'||target_id,0));
  if exists(select from public.gb_shields where uid=target_id and until_at>stamp) then return jsonb_build_object('alreadyActive',true);end if;
  insert into public.gb_shields(uid,started,until_at) values(target_id,stamp,stamp+interval '24 hours')
   on conflict(uid) do update set started=excluded.started,until_at=excluded.until_at where public.gb_shields.until_at<=stamp;
  if not found then return jsonb_build_object('alreadyActive',true);end if;
  insert into public.tb_log(actor,event,recipient) values(actor,'security.lock',target_id);
  perform public.tb_alert(target_id,'GemBay administrator activated a temporary security lock for 24 hours. Trading, new withdrawal requests and approval of queued withdrawals or gift transfers may be blocked. Contact support for review.');
  insert into public.gb_admin_pro_audit(actor,event,target,reason) values(actor,'security.lock',target_id::text,rationale);
  return jsonb_build_object('until',stamp+interval '24 hours');
 end if;
 raise exception 'Invalid action';
end $$;
revoke all on function public.gb_admin_pro_report(bigint,text,jsonb),public.gb_admin_pro_action(bigint,text,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.gb_admin_pro_report(bigint,text,jsonb),public.gb_admin_pro_action(bigint,text,jsonb) to service_role;
notify pgrst,'reload schema';
