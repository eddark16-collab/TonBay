-- Read-only administrative statistics; no changes to balances or eligibility.
create function public.gb_admin_user_insights(actor bigint, target bigint)
returns jsonb language sql stable security invoker set search_path='' as $$
select jsonb_build_object(
 'deposited',(select coalesce(sum(amount_nano),0)::text from public.tonbay_topups where telegram_id=target and tx_hash is not null),
 'withdrawn',(select coalesce(sum(amount),0)::text from public.tonbay_payouts where telegram_id=target and status='paid'),
 'pendingWithdrawal',(select coalesce(sum(amount),0)::text from public.tonbay_payouts where telegram_id=target and status in ('queued','signing')),
 'purchases',(select count(*) from public.tonbay_trades where buyer=target),
 'sales',(select count(*) from public.tonbay_trades where seller=target),
 'spent',(select coalesce(sum(price),0)::text from public.tonbay_trades where buyer=target),
 'saleProceeds',(select coalesce(sum(price-fee),0)::text from public.tonbay_trades where seller=target),
 'fees',(select coalesce(sum(fee),0)::text from public.tonbay_trades where seller=target),
 'referrals',(select count(*) from public.tb_members where inviter=target and uid<>target),
 'referralEarned',(select coalesce(sum(amount),0)::text from public.tb_rewards where recipient=target),
 'invitedBy',(select inviter::text from public.tb_members where uid=target),
 'memberRegistered',exists(select 1 from public.tb_members where uid=target),
 'betaAdmitted',coalesce((select admitted from public.tb_beta where uid=target),false),
 'lastTransaction',(select max(at_time) from (
  select confirmed_at at_time from public.tonbay_topups where telegram_id=target and tx_hash is not null
  union all select created_at from public.tonbay_payouts where telegram_id=target
  union all select sold_at from public.tonbay_trades where buyer=target or seller=target
  union all select earned from public.tb_rewards where recipient=target
 ) events)
) where actor=8176178257 and target>0
$$;
revoke all on function public.gb_admin_user_insights(bigint,bigint) from public,anon,authenticated,service_role;
grant execute on function public.gb_admin_user_insights(bigint,bigint) to service_role;
notify pgrst,'reload schema';
