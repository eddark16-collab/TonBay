-- Automatic TON withdrawals. Additive upgrade for the disabled beta schema
-- or first installation with an empty config. No deposit or user ledger writes.
set local lock_timeout='4s';
-- Serialize payout writes before row locks, including existing manual paths.
-- Use existing column privileges rather than granting unrestricted UPDATE.
create or replace function public.gb_payout_write_lock()
returns trigger language plpgsql security invoker set search_path='' as $gb_lock$
begin
 perform pg_advisory_xact_lock(8270416);
 return null;
end $gb_lock$;
revoke all on function public.gb_payout_write_lock() from public,anon,authenticated,service_role;
grant execute on function public.gb_payout_write_lock() to service_role;
create or replace trigger gb_payout_write_lock before insert or update or delete
 on public.tonbay_payouts for each statement execute function public.gb_payout_write_lock();

create table if not exists public.gb_auto_payout_config (
 singleton boolean primary key default true check(singleton),
 enabled boolean not null default false,
 source_raw text check(source_raw ~ '^0:[0-9a-f]{64}$')
);
insert into public.gb_auto_payout_config(singleton) values(true) on conflict do nothing;
alter table public.gb_auto_payout_config enable row level security;
revoke all on public.gb_auto_payout_config from public,anon,authenticated,service_role;
grant select on public.gb_auto_payout_config to service_role;

create table if not exists public.gb_auto_payout_attempts (
 payout_id uuid primary key references public.tonbay_payouts(id),
 source_raw text not null check(source_raw ~ '^0:[0-9a-f]{64}$'),
 destination text not null,
 amount bigint not null,
 telegram_id bigint not null,
 claimed_at timestamptz not null,
 verified_hash text unique check(verified_hash ~ '^[0-9a-f]{64}$')
);
alter table public.gb_auto_payout_attempts enable row level security;
revoke all on public.gb_auto_payout_attempts from public,anon,authenticated,service_role;
grant select,insert on public.gb_auto_payout_attempts to service_role;
grant update(verified_hash) on public.gb_auto_payout_attempts to service_role;

-- Follow-up to auto-payout-draft.sql. No secrets, signed messages or spendable
-- payloads are stored here. A lost response is never permission to resend.
create table if not exists public.gb_auto_dispatch (
 payout_id uuid primary key references public.gb_auto_payout_attempts(payout_id),
 source_raw text not null check(source_raw ~ '^0:[0-9a-f]{64}$'),
 seqno bigint not null check(seqno between 1 and 4294967294),
 message_hash text not null unique check(message_hash ~ '^[0-9a-f]{64}$'),
 valid_until timestamptz not null,
 sealed_at timestamptz not null default clock_timestamp(),
 unique(source_raw,seqno)
);
alter table public.gb_auto_dispatch enable row level security;
revoke all on public.gb_auto_dispatch from public,anon,authenticated,service_role;
grant select,insert on public.gb_auto_dispatch to service_role;


-- Setting the cutoff on the database clock prevents backfilling a paused queue.
alter table public.gb_auto_payout_config add column if not exists enabled_at timestamptz;
alter table public.gb_auto_payout_attempts add column if not exists confirmed_at timestamptz;
alter table public.gb_auto_payout_attempts add constraint gb_auto_ceiling check (amount=100000000);
grant update(confirmed_at) on public.gb_auto_payout_attempts to service_role;
grant update(enabled,source_raw) on public.gb_auto_payout_config to service_role;
create or replace function public.gb_maintain_cutoff() returns trigger language plpgsql set search_path='' as $$
begin
 perform pg_advisory_xact_lock(8270416);
 if new.enabled and new.source_raw is null then raise exception 'Missing source'; end if;
 new.enabled_at:=case when new.enabled then clock_timestamp() end;
 return new;
end $$;
revoke all on function public.gb_maintain_cutoff() from public,anon,authenticated;
create trigger gb_maintain_cutoff before update on public.gb_auto_payout_config
 for each row execute function public.gb_maintain_cutoff();

-- One eligible request globally per rolling day. Anything submitted during a
-- hold or a pause remains manual even after that restriction expires.
create view public.gb_auto_candidates with(security_invoker=true) as
 select p.id,p.telegram_id,p.amount,p.destination,p.created_at from public.tonbay_payouts p
 join public.gb_auto_payout_config c on c.singleton and c.enabled
 where p.status='queued' and p.amount=100000000 and p.created_at>c.enabled_at
 and p.created_at between statement_timestamp()-interval '10 minutes' and clock_timestamp()
 and not exists(select from public.gb_auto_payout_attempts a where a.verified_hash is null
   or a.confirmed_at is null or a.confirmed_at>=p.created_at-interval '24 hours');
revoke all on public.gb_auto_candidates from public,anon,authenticated;
grant select on public.gb_auto_candidates to service_role;

-- Caller must independently fetch fresh balances from two distinct verified wallets.
-- Never accept these arguments from Telegram clients.
create or replace function public.gb_auto_claim(ref uuid, expected_source text, treasury_nano numeric,
 hot_nano numeric, observed_at timestamptz)
returns setof public.gb_auto_payout_attempts
language plpgsql security invoker set search_path='' as $$
declare p public.tonbay_payouts%rowtype;
 cfg public.gb_auto_payout_config%rowtype;
 ts timestamptz;
 owed numeric;
begin
 perform pg_advisory_xact_lock(8270416);
 ts:=clock_timestamp();
 -- The statement trigger uses the same transaction lock for all payout writes.
 select * into cfg from public.gb_auto_payout_config where singleton;
 if cfg.enabled is distinct from true or cfg.source_raw is null
 or expected_source is distinct from cfg.source_raw then return; end if;
 if observed_at is null or observed_at<ts-interval '30 seconds' or observed_at>ts
 or treasury_nano is null or hot_nano is null or treasury_nano<0 or hot_nano<0
 or treasury_nano<>trunc(treasury_nano) or hot_nano<>trunc(hot_nano) or treasury_nano>1e20 or hot_nano>1e20 then return; end if;
 if exists(select 1 from public.tonbay_payouts where status='signing') then return; end if;
 select * into p from public.tonbay_payouts where id=ref and status='queued' for update;
 if not found or not exists(select from public.gb_auto_candidates where id=ref) then return; end if;
 perform public.gb_assert_open(p.telegram_id);
 select (public.tb_reserves(8176178257)->>'liabilities')::numeric into owed;
 if owed is null or owed<0 or treasury_nano+hot_nano<owed+100000000
 or hot_nano<p.amount+100000000 then return; end if;
 if exists(select 1 from public.gb_auto_payout_attempts where payout_id=ref) then return; end if;
 perform set_config('tonbay.actor','8176178257',true);
 update public.tonbay_payouts set status='signing',claimed_at=ts where id=ref and status='queued';
 if not found then return; end if;
 return query insert into public.gb_auto_payout_attempts(payout_id,source_raw,destination,amount,telegram_id,claimed_at)
 values(p.id,cfg.source_raw,p.destination,p.amount,p.telegram_id,ts) returning *;
end $$;
revoke all on function public.gb_auto_claim(uuid,text,numeric,numeric,timestamptz) from public,anon,authenticated,service_role;
grant execute on function public.gb_auto_claim(uuid,text,numeric,numeric,timestamptz) to service_role;

-- Called exclusively after trusted server verifies the actual chain transaction.
-- No caller-provided proof from user interfaces is accepted.
create or replace function public.gb_auto_confirm(ref uuid, proof text)
returns boolean language plpgsql security invoker set search_path='' as $$
declare a public.gb_auto_payout_attempts%rowtype;
begin
 if proof is null or proof !~ '^[0-9a-f]{64}$' then return false; end if;
 perform pg_advisory_xact_lock(8270416);
 -- The statement trigger shares this lock.
 select * into a from public.gb_auto_payout_attempts where payout_id=ref for update;
 if not found then return false; end if;
 if a.verified_hash is not null then return a.verified_hash=proof; end if;
 if not exists(select from public.gb_auto_dispatch d where d.payout_id=ref and d.source_raw=a.source_raw)
 then return false; end if;
 if exists(select 1 from public.tonbay_payouts where tx_hash=proof and id<>ref) then return false; end if;
 perform set_config('tonbay.actor','8176178257',true);
 update public.tonbay_payouts set status='paid',tx_hash=proof
 where id=ref and status='signing' and destination=a.destination and amount=a.amount
 and telegram_id=a.telegram_id and claimed_at=a.claimed_at and tx_hash is null;
 if not found then return false; end if;
 update public.gb_auto_payout_attempts set verified_hash=proof,confirmed_at=clock_timestamp() where payout_id=ref;
 return true;
end $$;
revoke all on function public.gb_auto_confirm(uuid,text) from public,anon,authenticated,service_role;
grant execute on function public.gb_auto_confirm(uuid,text) to service_role;
create or replace function public.gb_auto_seal(ref uuid, expected_source text, dest text, nano bigint,
 wallet_seqno bigint, message_id text, expires bigint, treasury_nano numeric, hot_nano numeric, observed_at timestamptz)
returns boolean language plpgsql security invoker set search_path='' as $$
declare
 a public.gb_auto_payout_attempts%rowtype;
 ts timestamptz;
 owed numeric;
begin
 perform pg_advisory_xact_lock(8270416);
 select * into a from public.gb_auto_payout_attempts where payout_id=ref and verified_hash is null;
 if not found or a.source_raw is distinct from expected_source or a.destination is distinct from dest
  or a.amount is distinct from nano then return false; end if;
 perform public.gb_assert_open(a.telegram_id);
 if not exists(select from public.gb_auto_payout_config where singleton and enabled and enabled_at<=a.claimed_at and source_raw=a.source_raw)
  or not exists(select from public.tonbay_payouts p where p.id=ref and p.status='signing' and p.tx_hash is null
    and p.amount=a.amount and p.destination=a.destination and p.telegram_id=a.telegram_id and p.claimed_at=a.claimed_at)
  or exists(select from public.tonbay_payouts where status='signing' and id<>ref)
  or exists(select from public.gb_auto_payout_attempts where verified_hash is null and payout_id<>ref)
 then return false; end if;
 ts:=clock_timestamp();
 if a.claimed_at<ts-interval '90 seconds' or a.claimed_at>ts or expires is null
  or expires not between extract(epoch from ts)+10 and extract(epoch from ts)+90
  or observed_at is null or observed_at not between ts-interval '30 seconds' and ts
  or treasury_nano is null or treasury_nano not between 0 and 1e20 or treasury_nano<>trunc(treasury_nano)
  or hot_nano is null or hot_nano not between a.amount+100000000 and 1e20 or hot_nano<>trunc(hot_nano)
 then return false; end if;
 owed:=(public.tb_reserves(8176178257)->>'liabilities')::numeric;
 if owed is null or owed<0 or treasury_nano+hot_nano<owed+100000000 then return false; end if;
 if a.amount<>100000000 or wallet_seqno is distinct from
    (select coalesce(max(d.seqno),0)+1 from public.gb_auto_dispatch d where d.source_raw=a.source_raw)
 or exists(select from public.gb_auto_payout_attempts x where x.payout_id<>ref and
    (x.confirmed_at is null or x.confirmed_at>=ts-interval '24 hours')) then return false; end if;
 insert into public.gb_auto_dispatch(payout_id,source_raw,seqno,message_hash,valid_until)
 values(ref,a.source_raw,wallet_seqno,message_id,to_timestamp(expires)) on conflict do nothing;
 return found;
end $$;
revoke all on function public.gb_auto_seal(uuid,text,text,bigint,bigint,text,bigint,numeric,numeric,timestamptz) from public,anon,authenticated,service_role;
grant execute on function public.gb_auto_seal(uuid,text,text,bigint,bigint,text,bigint,numeric,numeric,timestamptz) to service_role;
-- Only pg_cron can mint short-lived tickets. Consuming one is atomic.
create table public.gb_auto_tickets (
 token uuid primary key default gen_random_uuid(),expires timestamptz not null
);
create table public.gb_auto_monitor (
 singleton boolean primary key default true check(singleton),checked timestamptz, state text
);
insert into public.gb_auto_monitor(singleton) values(true);
alter table public.gb_auto_tickets enable row level security;
alter table public.gb_auto_monitor enable row level security;
revoke all on public.gb_auto_tickets,public.gb_auto_monitor from public,anon,authenticated,service_role;
grant delete,select on public.gb_auto_tickets to service_role;
grant select,update(checked,state) on public.gb_auto_monitor to service_role;
create function public.gb_take_auto_ticket(ticket uuid) returns boolean language plpgsql
security invoker set search_path='' as $$
begin
 delete from public.gb_auto_tickets where token=ticket and expires>clock_timestamp();
 return found;
end $$;
revoke all on function public.gb_take_auto_ticket(uuid) from public,anon,authenticated;
grant execute on function public.gb_take_auto_ticket(uuid) to service_role;
notify pgrst,'reload schema';
