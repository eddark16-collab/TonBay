-- Preserve original attempts; never treat a cancelled attempt as paid.
alter table public.gb_auto_payout_attempts
 add column recovered_at timestamptz,
 add column recovery_head_hash text,
 add column recovery_seqno bigint,
 add column recovery_observed_at timestamptz,
 add constraint gb_auto_recovery_evidence check (
 (recovered_at is null and recovery_head_hash is null and recovery_seqno is null and recovery_observed_at is null)
 or (recovered_at is not null and verified_hash is null and confirmed_at is null
 and recovery_head_hash is not null and recovery_head_hash ~ '^[0-9a-f]{64}$'
 and recovery_seqno is not null and recovery_seqno between 1 and 4294967294
 and recovery_observed_at is not null)
 );
create or replace view public.gb_auto_candidates with (security_invoker=true) as
SELECT p.id,
    p.telegram_id,
    p.amount,
    p.destination,
    p.created_at
   FROM tonbay_payouts p
     JOIN gb_auto_payout_config c ON c.singleton AND c.enabled
  WHERE p.status = 'queued'::text AND p.amount = 100000000 AND p.created_at > c.enabled_at AND p.created_at >= (statement_timestamp() - '00:10:00'::interval) AND p.created_at <= clock_timestamp() AND NOT (EXISTS ( SELECT
           FROM gb_auto_payout_attempts a
          WHERE a.recovered_at IS NULL AND (a.verified_hash IS NULL OR a.confirmed_at IS NULL OR a.confirmed_at >= (p.created_at - '24:00:00'::interval))));
CREATE OR REPLACE FUNCTION public.gb_auto_seal(ref uuid, expected_source text, dest text, nano bigint, wallet_seqno bigint, message_id text, expires bigint, treasury_nano numeric, hot_nano numeric, observed_at timestamp with time zone)
 RETURNS boolean
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
 a public.gb_auto_payout_attempts%rowtype;
 ts timestamptz;
 owed numeric;
begin
 perform pg_advisory_xact_lock(8270416);
 select * into a from public.gb_auto_payout_attempts where payout_id=ref and verified_hash is null and recovered_at is null;
 if not found or a.source_raw is distinct from expected_source or a.destination is distinct from dest
  or a.amount is distinct from nano then return false; end if;
 perform public.gb_assert_open(a.telegram_id);
 if not exists(select from public.gb_auto_payout_config where singleton and enabled and enabled_at<=a.claimed_at and source_raw=a.source_raw)
  or not exists(select from public.tonbay_payouts p where p.id=ref and p.status='signing' and p.tx_hash is null
    and p.amount=a.amount and p.destination=a.destination and p.telegram_id=a.telegram_id and p.claimed_at=a.claimed_at)
  or exists(select from public.tonbay_payouts where status='signing' and id<>ref)
  or exists(select from public.gb_auto_payout_attempts where verified_hash is null and recovered_at is null and payout_id<>ref)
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
 or exists(select from public.gb_auto_payout_attempts x where x.payout_id<>ref and x.recovered_at is null and
    (x.confirmed_at is null or x.confirmed_at>=ts-interval '24 hours')) then return false; end if;
 insert into public.gb_auto_dispatch(payout_id,source_raw,seqno,message_hash,valid_until)
 values(ref,a.source_raw,wallet_seqno,message_id,to_timestamp(expires)) on conflict do nothing;
 return found;
end $function$;
create or replace function public.gb_auto_recover_unsealed(ref uuid, expected_source text, head_hash text, wallet_seqno bigint, observed_at timestamptz)
returns boolean language plpgsql security invoker set search_path='' as $recovery$
declare a public.gb_auto_payout_attempts%rowtype; p public.tonbay_payouts%rowtype; ts timestamptz;
begin
 perform pg_advisory_xact_lock(8270416);
 ts:=clock_timestamp();
 if observed_at is null or observed_at not between ts-interval '30 seconds' and ts
 or head_hash is null or head_hash !~ '^[0-9a-f]{64}$'
 or wallet_seqno is null or wallet_seqno not between 1 and 4294967294
 or not exists(select from public.gb_auto_payout_config where singleton and enabled=false and source_raw=expected_source)
 then return false; end if;
 select * into a from public.gb_auto_payout_attempts where payout_id=ref for update;
 if not found or a.recovered_at is not null or a.verified_hash is not null or a.confirmed_at is not null
 or a.source_raw is distinct from expected_source or a.claimed_at>ts-interval '2 minutes'
 or observed_at<a.claimed_at or exists(select from public.gb_auto_dispatch where payout_id=ref)
 or wallet_seqno is distinct from (select coalesce(max(seqno),0)+1 from public.gb_auto_dispatch where source_raw=expected_source)
 then return false; end if;
 select * into p from public.tonbay_payouts where id=ref for update;
 if not found or p.status<>'signing' or p.tx_hash is not null
 or p.destination is distinct from a.destination or p.amount is distinct from a.amount
 or p.telegram_id is distinct from a.telegram_id or p.claimed_at is distinct from a.claimed_at
 then return false; end if;
 -- Only the authenticated owner route calls this after fresh independent chain reads.
 -- No direct balance write; existing cancelled status releases the reservation.
 perform set_config('tonbay.actor','8176178257',true);
 update public.tonbay_payouts set status='cancelled' where id=ref and status='signing';
 if not found then return false; end if;
 update public.gb_auto_payout_attempts set recovered_at=ts,recovery_head_hash=head_hash,
 recovery_seqno=wallet_seqno,recovery_observed_at=observed_at where payout_id=ref;
 return true;
end $recovery$;
revoke all on function public.gb_auto_recover_unsealed(uuid,text,text,bigint,timestamptz) from public,anon,authenticated;
grant execute on function public.gb_auto_recover_unsealed(uuid,text,text,bigint,timestamptz) to service_role;
