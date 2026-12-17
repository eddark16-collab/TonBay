-- Production only. Install after the matching Vercel deployment is ready.
-- A paused, empty queue receives a heartbeat every 15 minutes.
select cron.schedule('gembay-auto-withdrawals','* * * * *',$job$
 with removed as (delete from public.gb_auto_tickets where expires<=now()),
 issued as (
   insert into public.gb_auto_tickets(expires)
   select now()+interval '55 seconds'
   where exists(select from public.gb_auto_payout_config where enabled)
      or exists(select from public.gb_auto_payout_attempts where verified_hash is null)
      or exists(select from public.gb_auto_monitor where checked is null or checked<=now()-interval '895 seconds')
   returning token
 )
 select net.http_post(url:='https://tonbay.vercel.app/api/cron-deposits',
   body:=jsonb_build_object('action','autoPayoutTick','ticket',token),
   timeout_milliseconds:=45000) from issued;
$job$);
