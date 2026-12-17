-- Follow-up to auto-payout-draft.sql. No secrets, signed messages or spendable
-- payloads are stored here. A lost response is never permission to resend.
create table public.gb_auto_dispatch (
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

create function public.gb_auto_seal(ref uuid, expected_source text, dest text, nano bigint,
 wallet_seqno bigint, message_id text, expires bigint, treasury_nano numeric, hot_nano numeric, observed_at timestamptz)
returns boolean language plpgsql security invoker set search_path='' as $$
declare
 a public.gb_auto_payout_attempts%rowtype;
 ts timestamptz;
 owed numeric; user_total numeric; global_total numeric;
begin
 perform pg_advisory_xact_lock(8270416);
 select * into a from public.gb_auto_payout_attempts where payout_id=ref and verified_hash is null;
 if not found or a.source_raw is distinct from expected_source or a.destination is distinct from dest
  or a.amount is distinct from nano then return false; end if;
 perform public.gb_assert_open(a.telegram_id);
 if not exists(select from public.gb_auto_payout_config where singleton and enabled and source_raw=a.source_raw)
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
 select coalesce(sum(amount),0),coalesce(sum(amount) filter(where telegram_id=a.telegram_id),0)
 into global_total,user_total from public.gb_auto_payout_attempts
 where claimed_at>=ts-interval '24 hours' or verified_hash is null;
 if user_total>10000000000 or global_total>50000000000 then return false; end if;
 insert into public.gb_auto_dispatch(payout_id,source_raw,seqno,message_hash,valid_until)
 values(ref,a.source_raw,wallet_seqno,message_id,to_timestamp(expires)) on conflict do nothing;
 return found;
end $$;
revoke all on function public.gb_auto_seal(uuid,text,text,bigint,bigint,text,bigint,numeric,numeric,timestamptz) from public,anon,authenticated,service_role;
grant execute on function public.gb_auto_seal(uuid,text,text,bigint,bigint,text,bigint,numeric,numeric,timestamptz) to service_role;
notify pgrst,'reload schema';
