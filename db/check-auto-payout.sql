-- Run in an isolated staging database only. No configuration, payments,
-- attempts, alerts or ledger entries from this transaction are committed.
begin;
set local lock_timeout = '2s';
set local statement_timeout = '10s';
do $$
begin
 if not exists (select from public.gb_auto_payout_config where not enabled and source_raw is null)
    or exists (select from public.gb_auto_payout_attempts)
    or exists (select from public.tonbay_payouts where status='signing')
 then raise exception 'Use a clean disabled staging environment'; end if;
end $$;
update public.gb_auto_payout_config set enabled=true, source_raw='0:'||repeat('a',64) where singleton;
set local role service_role;
do $$
declare
 test_ref uuid:=gen_random_uuid();
 uid bigint:=880000000000008;
 mock_treasury numeric:=(public.tb_reserves(8176178257)->>'liabilities')::numeric+100000000;
 src text:='0:'||repeat('a',64);
 dest text:='UQBFRUVFRUVFRUVFRUVFRUVFRUVFRUVFRUVFRUVFRUVFRTUa';
 expires bigint:=extract(epoch from clock_timestamp())::bigint+60;
 proof text:=replace(gen_random_uuid()::text,'-','')||replace(gen_random_uuid()::text,'-','');
begin
 insert into public.tonbay_payouts(id,telegram_id,amount,destination,created_at)
 values(test_ref,uid,100000000,dest,clock_timestamp());
 if exists(select from public.gb_auto_claim(test_ref,src,mock_treasury,199999999,clock_timestamp()))
 or exists(select from public.gb_auto_claim(test_ref,src,mock_treasury,200000000,clock_timestamp()-interval '31 seconds'))
 or exists(select from public.gb_auto_claim(test_ref,'0:'||repeat('b',64),mock_treasury,200000000,clock_timestamp()))
 then raise exception 'Unsafe claim'; end if;
 insert into public.gb_shields(uid,started,until_at) values(uid,now(),now()+interval '1 hour');
 begin
   perform public.gb_auto_claim(test_ref,src,mock_treasury,200000000,clock_timestamp());
   raise exception 'Shield bypassed';
 exception when sqlstate 'GB423' then null;
 end;
 update public.gb_shields set until_at=clock_timestamp()-interval '1 second' where gb_shields.uid=880000000000008;
 if (select count(*) from public.gb_auto_claim(test_ref,src,mock_treasury,200000000,clock_timestamp()))<>1
 then raise exception 'Eligible claim failed'; end if;
 if exists(select from public.gb_auto_claim(test_ref,src,mock_treasury,200000000,clock_timestamp()))
 or exists(select from public.tb_payout(uid,test_ref,'cancelWithdrawal',null))
 or exists(select from public.tb_payout(8176178257,test_ref,'claimPayout',null))
 then raise exception 'Duplicate claim or cancellation'; end if;
 if public.gb_auto_seal(test_ref,src,dest,100000001,1,repeat('f',64),expires,mock_treasury,200000000,clock_timestamp())
 or public.gb_auto_seal(test_ref,src,dest,100000000,1,repeat('f',64),expires,mock_treasury,199999999,clock_timestamp())
 or public.gb_auto_seal(test_ref,src,dest,100000000,1,repeat('f',64),expires,mock_treasury,200000000,clock_timestamp()-interval '31 seconds')
 then raise exception 'Unsafe dispatch'; end if;
 if not public.gb_auto_seal(test_ref,src,dest,100000000,1,repeat('f',64),expires,mock_treasury,200000000,clock_timestamp())
 then raise exception 'Dispatch refused'; end if;
 if public.gb_auto_seal(test_ref,src,dest,100000000,2,repeat('e',64),expires,mock_treasury,200000000,clock_timestamp())
 then raise exception 'Duplicate dispatch'; end if;
 if not public.gb_auto_confirm(test_ref,proof) then raise exception 'Confirmation failed'; end if;
 if not public.gb_auto_confirm(test_ref,proof) or public.gb_auto_confirm(test_ref,repeat('e',64))
 then raise exception 'Invalid proof replay behavior'; end if;
 if (select count(*) from public.tb_log l where l.ref=test_ref and l.event='payout.paid')<>1
 then raise exception 'Expected just one paid event'; end if;
end $$;
select 'PASS' as simulated_claim_dispatch_and_confirmation;
rollback;
