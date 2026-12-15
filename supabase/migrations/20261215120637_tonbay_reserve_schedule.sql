-- Install after deployment. The first check runs on the next minute, then every five minutes.
select cron.schedule('tonbay-reserve-check','* * * * *',$job$
 with removed as (delete from public.tb_reserve_tokens where expires<=now()),
 issued as (
  insert into public.tb_reserve_tokens(token,expires)
  select gen_random_uuid(),now()+interval '55 seconds'
  where exists(select from public.tb_reserve_check where checked is null or checked<=now()-interval '295 seconds')
  returning token
 )
 select net.http_post(url:='https://tonbay.vercel.app/api/gifts',
 body:=jsonb_build_object('action','reserveTick','ticket',token),timeout_milliseconds:=20000) from issued;
$job$);
