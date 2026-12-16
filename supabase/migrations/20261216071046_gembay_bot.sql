-- Telegram bot messages, explicit subscriptions and one-use server jobs.
create table public.gb_tickets (
 token uuid primary key default gen_random_uuid(), purpose text not null check(purpose in ('configure','dispatch')),
 expires timestamptz not null default now()+interval '75 seconds'
);
create table public.gb_bot_updates (
 id bigint primary key, received timestamptz not null default now()
);
create table public.gb_subscriptions (
 uid bigint primary key check(uid>0), opted_at timestamptz not null default now()
);
create table public.gb_channel (
 singleton boolean primary key default true check(singleton),
 enabled boolean not null default true, can_post boolean not null default false, checked timestamptz
);
insert into public.gb_channel(singleton) values(true);
create table public.gb_drafts (
 id uuid primary key default gen_random_uuid(), body text not null check(length(body) between 1 and 3000),
 created timestamptz not null default now(), decided timestamptz, approved boolean
);
create table public.gb_queue (
 id uuid primary key default gen_random_uuid(), kind text not null check(kind in ('broadcast','listing','sale','day','giveaway')),
 ref text not null, recipient bigint not null default 0, content jsonb not null default '{}',
 created timestamptz not null default now(), expires timestamptz not null default now()+interval '1 day',
 state text not null default 'queued' check(state in ('queued','sending','sent','failed','cancelled')),
 unique(kind,ref,recipient), check((kind='broadcast' and recipient>0) or (kind<>'broadcast' and recipient=0))
);
create index gb_queue_due on public.gb_queue(created) where state='queued';
create index gb_queue_recipient on public.gb_queue(recipient) where state='queued';
do $$
declare t text;
begin
 foreach t in array array['gb_tickets','gb_bot_updates','gb_subscriptions','gb_channel','gb_drafts','gb_queue'] loop
  execute format('alter table public.%I enable row level security',t);
  execute format('revoke all on public.%I from public,anon,authenticated,service_role',t);
  execute format('grant select on public.%I to service_role',t);
 end loop;
end $$;
grant delete on public.gb_tickets to service_role;
grant insert on public.gb_bot_updates to service_role;
grant insert,delete on public.gb_subscriptions to service_role;
grant update on public.gb_channel to service_role;
grant insert,update(decided,approved) on public.gb_drafts to service_role;
grant insert,update(state) on public.gb_queue to service_role;

create function public.gb_take(token_id uuid,job text) returns boolean language plpgsql security invoker set search_path='' as $$
begin
 delete from public.gb_tickets where token=token_id and purpose=job and expires>now();
 return found;
end $$;
create function public.gb_seen(event_id bigint) returns boolean language plpgsql security invoker set search_path='' as $$
begin
 insert into public.gb_bot_updates(id) values(event_id) on conflict do nothing;
 return found;
end $$;
create function public.gb_preferences(person bigint,op text) returns jsonb language plpgsql security invoker set search_path='' as $$
begin
 if person is null or person<=0 then raise exception 'Invalid user'; end if;
 perform pg_advisory_xact_lock(person);
 if op='subscribe' then
   insert into public.gb_subscriptions(uid) values(person) on conflict do nothing;
 elsif op in ('unsubscribe','stop') then
   delete from public.gb_subscriptions where uid=person;
   update public.gb_queue set state='cancelled' where recipient=person and state='queued';
 end if;
 if op in ('alerts_on','alerts_off','stop') then
   if op='alerts_on' then perform public.tb_join(person,null); end if;
   update public.tb_members set alerts=(op='alerts_on') where uid=person;
 end if;
 return jsonb_build_object('news',exists(select from public.gb_subscriptions where uid=person),
   'alerts',exists(select from public.tb_members where uid=person and alerts));
end $$;
create function public.gb_admin(actor bigint,op text,content_text text default null,draft uuid default null) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare d public.gb_drafts%rowtype; n int;
begin
 if actor is distinct from 8176178257 then raise exception 'Forbidden'; end if;
 if op='draft' then
  insert into public.gb_drafts(body) values(btrim(content_text)) returning * into d;
  return jsonb_build_object('draft',d.id,'count',(select count(*) from public.gb_subscriptions));
 elsif op in ('confirm','cancel') then
  update public.gb_drafts set approved=(op='confirm'),decided=now()
    where id=draft and decided is null and created>now()-interval '15 minutes' returning * into d;
  if not found then return jsonb_build_object('expired',true); end if;
  if op='cancel' then return jsonb_build_object('cancelled',true); end if;
  insert into public.gb_queue(kind,ref,recipient)
   select 'broadcast',d.id::text,uid from public.gb_subscriptions where opted_at<=d.created;
  get diagnostics n=row_count;
  return jsonb_build_object('queued',n);
 elsif op in ('channel_on','channel_off') then
  update public.gb_channel set enabled=(op='channel_on') where singleton;
  if op='channel_off' then update public.gb_queue set state='cancelled' where recipient=0 and state='queued'; end if;
 end if;
 return jsonb_build_object('users',(select count(*) from public.tb_members),
  'subscribers',(select count(*) from public.gb_subscriptions),
  'testers',(select count(*) from public.tb_beta where admitted),
  'pending',(select count(*) from public.tb_beta where applied is not null and not admitted),
  'gifts',(select count(*) from public.tonbay_gifts where delivery in ('requested','approved')),
  'payouts',(select count(*) from public.tonbay_payouts where status in ('queued','signing')),
  'stats',public.tb_market_report(0)-'history',
  'channel',(select jsonb_build_object('enabled',enabled,'allowed',can_post) from public.gb_channel where singleton),
  'giveaway',(select jsonb_build_object('prize',prize,'closing',closing,'drawn',winner is not null,
    'entries',(select count(*) from public.tb_entries where round_id=c.round_id)) from public.tb_campaign c where singleton));
end $$;

-- Only publicly visible items can create channel events. Price edits never create new announcements.
create function public.gb_event() returns trigger language plpgsql security invoker set search_path='' as $$
begin
 if not exists(select from public.gb_channel where singleton and enabled and can_post) then return new; end if;
 if tg_table_name='tonbay_gifts' then
  if old.offer is null and new.offer is not null and new.delivery='stored' then
   insert into public.gb_queue(kind,ref,content,expires) values('listing',new.offer::text,
     jsonb_build_object('slug',new.slug,'price',new.price::text),now()+interval '2 hours') on conflict do nothing;
  end if;
 elsif tg_table_name='tonbay_trades' then
  insert into public.gb_queue(kind,ref,content)
   select 'sale',new.offer::text,jsonb_build_object('slug',slug,'price',new.price::text)
   from public.tonbay_gifts where id=new.gift_id on conflict do nothing;
 elsif tg_table_name='tb_campaign' then
  if new.round_id is not null and new.round_id is distinct from old.round_id and new.closing>now() then
   insert into public.gb_queue(kind,ref,content,expires) values('giveaway',new.round_id::text,
    jsonb_build_object('prize',new.prize,'closing',new.closing),new.closing) on conflict do nothing;
  end if;
 end if;
 return new;
end $$;
create trigger gb_listing after update of offer on public.tonbay_gifts for each row execute function public.gb_event();
create trigger gb_sale after insert on public.tonbay_trades for each row execute function public.gb_event();
create trigger gb_giveaway after update of round_id on public.tb_campaign for each row execute function public.gb_event();

create function public.gb_daily() returns void language plpgsql security invoker set search_path='' as $$
declare midnight timestamptz:=date_trunc('day',now() at time zone 'utc') at time zone 'utc';
begin
 if exists(select from public.gb_channel where singleton and enabled and can_post) then
  insert into public.gb_queue(kind,ref,content,expires)
  select 'day',to_char((midnight-interval '1 day') at time zone 'utc','YYYY-MM-DD'),
   jsonb_build_object('sales',count(*),'volume',sum(price)::text),now()+interval '6 hours'
  from public.tonbay_trades where sold_at>=midnight-interval '1 day' and sold_at<midnight
  having count(*)>0 on conflict do nothing;
 end if;
end $$;

-- Claim each delivery once. Treat ambiguous Telegram timeouts as unconfirmed, never replay a post.
create function public.gb_outgoing() returns jsonb language plpgsql security invoker set search_path='' as $$
declare result jsonb;
begin
 update public.gb_queue q set state='cancelled' where q.state='queued' and
 (q.expires<=now() or (q.kind='listing' and not exists(select from public.tonbay_gifts g where g.offer::text=q.ref and g.delivery='stored'))
 or (q.kind='broadcast' and not exists(select from public.gb_subscriptions where uid=q.recipient and opted_at<=q.created))
 or (q.recipient=0 and not exists(select from public.gb_channel where enabled and can_post and singleton)));
 with private_jobs as (
   select id from public.gb_queue where state='queued' and recipient>0 order by created limit 5 for update skip locked
 ), channel_jobs as (
   select id from public.gb_queue where state='queued' and recipient=0 order by created limit 1 for update skip locked
 ), upcoming as (
   select id from private_jobs union all select id from channel_jobs
 ), changed as (
  update public.gb_queue q set state='sending' from upcoming u where q.id=u.id returning q.*
 )
 select coalesce(jsonb_agg(jsonb_build_object('id',c.id,'kind',c.kind,'ref',c.ref,'recipient',c.recipient,'content',c.content,'text',d.body)),'[]'::jsonb)
 into result from changed c left join public.gb_drafts d on c.kind='broadcast' and d.id::text=c.ref and d.approved;
 return result;
end $$;
do $$
declare f regprocedure;
begin
 for f in select oid::regprocedure from pg_proc where pronamespace='public'::regnamespace and proname in
 ('gb_take','gb_seen','gb_preferences','gb_admin','gb_event','gb_daily','gb_outgoing') loop
   execute format('revoke all on function %s from public,anon,authenticated',f);
   execute format('grant execute on function %s to service_role',f);
 end loop;
end $$;
notify pgrst,'reload schema';
