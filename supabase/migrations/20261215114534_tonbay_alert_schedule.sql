-- Install after deployment of the matching /api/gifts worker.
select cron.schedule('tonbay-market-alerts','* * * * *',$job$
  with expired as (delete from public.tb_ticks where expires<=now()),
  ticket as (
    insert into public.tb_ticks(token,expires)
    select gen_random_uuid(),now()+interval '55 seconds'
    where exists(select from public.tonbay_gifts where delivery='stored' and offer is null and inspect_at<=now())
    or exists(select from public.tb_alerts a join public.tb_members m on m.uid=a.recipient
      where m.alerts and a.sent is null and a.retry<=now() and a.tries<4 and a.created>now()-interval '1 day')
    returning token
  )
  select net.http_post(url:='https://tonbay.vercel.app/api/gifts',
    body:=jsonb_build_object('action','alertTick','ticket',token),timeout_milliseconds:=25000)
  from ticket;
$job$);
