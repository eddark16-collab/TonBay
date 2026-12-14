create or replace function public.tonbay_dashboard(actor bigint, page_no integer, payout_page integer, search_id text)
returns jsonb language sql stable security invoker set search_path='' as $$
with accounts as (
 select telegram_id as uid from public.tonbay_users
 union select telegram_id from public.tonbay_topups
 union select owner_id from public.tonbay_gifts
 union select buyer from public.tonbay_trades
 union select seller from public.tonbay_trades
 union select telegram_id from public.tonbay_payouts
), filtered as (
 select uid from accounts where uid>0 and (search_id='' or uid::text=search_id)
), members as (
 select uid::text as id,public.tonbay_available(uid)::text as nano,
 (select username from public.tonbay_users where telegram_id=uid limit 1) as username,
 (select count(*) from public.tonbay_gifts where owner_id=uid and delivery<>'delivered') as gifts
 from filtered order by uid limit 20 offset page_no*20
), pending as (
 select id,telegram_id::text as requester,destination,amount::text as nano,status,created_at
 from public.tonbay_payouts where status in ('queued','signing')
 order by created_at,id limit 10 offset payout_page*10
)
select jsonb_build_object(
 'users',(select count(*) from accounts where uid>0),
 'matches',(select count(*) from filtered),
 'members',coalesce((select jsonb_agg(m) from members m),'[]'),
 'payouts',coalesce((select jsonb_agg(p) from pending p),'[]'),
 'pending',(select count(*) from public.tonbay_payouts where status in ('queued','signing')),
 'paid',(select coalesce(sum(amount),0)::text from public.tonbay_payouts where status='paid'),
 'volume',(select coalesce(sum(price),0)::text from public.tonbay_trades),
 'sales',(select count(*) from public.tonbay_trades),
 'fees',(select coalesce(sum(fee),0)::text from public.tonbay_trades),
 'deposits',(select coalesce(sum(amount_nano),0)::text from public.tonbay_topups where tx_hash is not null),
 'deliveries',(select count(*) from public.tonbay_gifts where delivery in ('requested','approved'))
) where actor=8176178257
$$;
revoke all on function public.tonbay_dashboard(bigint,integer,integer,text) from public,anon,authenticated;
grant execute on function public.tonbay_dashboard(bigint,integer,integer,text) to service_role;
notify pgrst,'reload schema';
