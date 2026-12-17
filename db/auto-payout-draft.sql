-- DRAFT ONLY. Do not apply in production until reviewed and tested.
begin;
-- Serialize payout writes before row locks, including existing manual paths.
-- Use existing column privileges rather than granting unrestricted UPDATE.
create function public.gb_payout_write_lock()
returns trigger language plpgsql security invoker set search_path='' as $gb_lock$
begin
 perform pg_advisory_xact_lock(8270416);
 return null;
end $gb_lock$;
revoke all on function public.gb_payout_write_lock() from public,anon,authenticated,service_role;
grant execute on function public.gb_payout_write_lock() to service_role;
create trigger gb_payout_write_lock before insert or update or delete
 on public.tonbay_payouts for each statement execute function public.gb_payout_write_lock();

create table public.gb_auto_payout_config (
 singleton boolean primary key default true check(singleton),
 enabled boolean not null default false,
 source_raw text check(source_raw ~ '^0:[0-9a-f]{64}$')
);
insert into public.gb_auto_payout_config(singleton) values(true);
alter table public.gb_auto_payout_config enable row level security;
revoke all on public.gb_auto_payout_config from public,anon,authenticated,service_role;
grant select on public.gb_auto_payout_config to service_role;

create table public.gb_auto_payout_attempts (
 payout_id uuid primary key references public.tonbay_payouts(id),
 source_raw text not null check(source_raw ~ '^0:[0-9a-f]{64}$'),
 destination text not null,
 amount bigint not null check(amount between 100000000 and 10000000000),
 telegram_id bigint not null,
 claimed_at timestamptz not null,
 verified_hash text unique check(verified_hash ~ '^[0-9a-f]{64}$')
);
alter table public.gb_auto_payout_attempts enable row level security;
revoke all on public.gb_auto_payout_attempts from public,anon,authenticated,service_role;
grant select,insert on public.gb_auto_payout_attempts to service_role;
grant update(verified_hash) on public.gb_auto_payout_attempts to service_role;

-- Caller must independently fetch fresh balances from two distinct verified wallets.
-- Never accept these arguments from Telegram clients.
create function public.gb_auto_claim(ref uuid, expected_source text, treasury_nano numeric,
 hot_nano numeric, observed_at timestamptz)
returns setof public.gb_auto_payout_attempts
language plpgsql security invoker set search_path='' as $$
declare p public.tonbay_payouts%rowtype;
 cfg public.gb_auto_payout_config%rowtype;
 ts timestamptz:=clock_timestamp();
 owed numeric; user_total numeric; global_total numeric;
begin
 perform pg_advisory_xact_lock(8270416);
 -- The statement trigger uses the same transaction lock for all payout writes.
 select * into cfg from public.gb_auto_payout_config where singleton;
 if cfg.enabled is distinct from true or cfg.source_raw is null
 or expected_source is distinct from cfg.source_raw then return; end if;
 if observed_at is null or observed_at<ts-interval '30 seconds' or observed_at>ts
 or treasury_nano is null or hot_nano is null or treasury_nano<0 or hot_nano<0
 or treasury_nano>1e20 or hot_nano>1e20 then return; end if;
 if exists(select 1 from public.tonbay_payouts where status='signing') then return; end if;
 select * into p from public.tonbay_payouts where id=ref and status='queued' for update;
 if not found or p.amount not between 100000000 and 10000000000 then return; end if;
 perform public.gb_assert_open(p.telegram_id);
 select (public.tb_reserves(8176178257)->>'liabilities')::numeric into owed;
 if owed is null or owed<0 or treasury_nano+hot_nano<owed+100000000
 or hot_nano<p.amount+100000000 then return; end if;
 select coalesce(sum(amount),0),coalesce(sum(amount) filter(where telegram_id=p.telegram_id),0)
 into global_total,user_total from public.gb_auto_payout_attempts
 where claimed_at>=ts-interval '24 hours' or verified_hash is null;
 if user_total+p.amount>10000000000 or global_total+p.amount>50000000000 then return; end if;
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
create function public.gb_auto_confirm(ref uuid, proof text)
returns boolean language plpgsql security invoker set search_path='' as $$
declare a public.gb_auto_payout_attempts%rowtype;
begin
 if proof is null or proof !~ '^[0-9a-f]{64}$' then return false; end if;
 perform pg_advisory_xact_lock(8270416);
 -- The statement trigger shares this lock.
 select * into a from public.gb_auto_payout_attempts where payout_id=ref for update;
 if not found then return false; end if;
 if a.verified_hash is not null then return a.verified_hash=proof; end if;
 if exists(select 1 from public.tonbay_payouts where tx_hash=proof and id<>ref) then return false; end if;
 perform set_config('tonbay.actor','8176178257',true);
 update public.tonbay_payouts set status='paid',tx_hash=proof
 where id=ref and status='signing' and destination=a.destination and amount=a.amount
 and telegram_id=a.telegram_id and claimed_at=a.claimed_at and tx_hash is null;
 if not found then return false; end if;
 update public.gb_auto_payout_attempts set verified_hash=proof where payout_id=ref;
 return true;
end $$;
revoke all on function public.gb_auto_confirm(uuid,text) from public,anon,authenticated,service_role;
grant execute on function public.gb_auto_confirm(uuid,text) to service_role;
commit;
