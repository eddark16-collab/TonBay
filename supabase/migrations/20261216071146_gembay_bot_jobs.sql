-- Telegram delivery is separate from the reserve and gift inspection workers.
select cron.schedule('gembay-bot-outbox','* * * * *',$job$
 with cleanup as (delete from public.gb_tickets where expires<=now()),
 issued as (
  insert into public.gb_tickets(purpose)
  select 'dispatch' where exists(select from public.gb_queue where state='queued')
  returning token
 )
 select net.http_post(url:='https://tonbay.vercel.app/api/register-webhook',
  body:=jsonb_build_object('job','dispatch','ticket',token),timeout_milliseconds:=25000) from issued;
$job$);
select cron.schedule('gembay-bot-daily','5 0 * * *',$job$
 select public.gb_daily();
 delete from public.gb_bot_updates where received<now()-interval '3 days';
 delete from public.gb_queue where expires<now()-interval '7 days';
 delete from public.gb_drafts where created<now()-interval '8 days';
$job$);
