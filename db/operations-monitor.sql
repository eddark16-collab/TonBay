-- Operational telemetry only. No wallet, balance, transaction or signing writes.
create table public.gb_ton_usage_hour(
 hour_at timestamptz not null,
 provider text not null check(provider in ('tonapi','toncenter')),
 outcome text not null check(outcome in ('ok','rate_limited','http_error','network_error')),
 attempts bigint not null default 1 check(attempts>0),
 primary key(hour_at,provider,outcome)
);
create table public.gb_ops_alert_state(
 signal text primary key check(signal in ('ton_errors','api_blocks','reserve_stale','payout_stale')),
 active boolean not null default false,
 checked_at timestamptz not null,
 changed_at timestamptz not null
);
alter table public.gb_ton_usage_hour enable row level security;
alter table public.gb_ops_alert_state enable row level security;
revoke all on public.gb_ton_usage_hour,public.gb_ops_alert_state from public,anon,authenticated,service_role;
grant select,insert,update on public.gb_ton_usage_hour to service_role;
grant select on public.gb_ops_alert_state to service_role;
create function public.gb_record_ton_read(source_name text,result_name text)
returns boolean language plpgsql security invoker set search_path='' as $$
begin
 insert into public.gb_ton_usage_hour as u(hour_at,provider,outcome)
 values(date_trunc('hour',clock_timestamp(),'UTC'),source_name,result_name)
 on conflict(hour_at,provider,outcome) do update set attempts=u.attempts+1;
 return true;
end $$;
create function public.gb_ops_report(person bigint)
returns jsonb language plpgsql stable security invoker set search_path='' as $$
begin
 if person is distinct from 8176178257 then raise exception 'Forbidden'; end if;
 return jsonb_build_object('usage',coalesce((select jsonb_agg(x order by x.provider,x.outcome) from
 (select provider,outcome,sum(attempts)::text attempts from public.gb_ton_usage_hour
 where hour_at>=date_trunc('day',now(),'UTC') group by provider,outcome)x),'[]'::jsonb),
 'signals',coalesce((select jsonb_agg(x order by x.signal) from public.gb_ops_alert_state x),'[]'::jsonb));
end $$;
-- Run only on the production database as its scheduler owner; never expose as an API.
create function public.gb_ops_scan()
returns integer language plpgsql security invoker set search_path='' as $$
declare r record; prior boolean; stamp timestamptz:=clock_timestamp(); emitted integer:=0;
begin
 perform pg_advisory_xact_lock(271881,23001);
 for r in
 select 'ton_errors'::text signal,
 (select coalesce(sum(attempts),0)>=10 from public.gb_ton_usage_hour where hour_at>=date_trunc('hour',stamp,'UTC') and outcome<>'ok') active,
 'TON read errors: 10 or more in the current UTC hour. Review provider usage and service logs.'::text message
 union all select 'api_blocks',(select coalesce(sum(blocked),0)>=100 from public.gb_api_limits where utc_day=(stamp at time zone 'UTC')::date),
 'API protection: 100 or more requests blocked today. Review Security Center.'
 union all select 'reserve_stale',not exists(select 1 from public.tb_reserve_check where singleton and checked>=stamp-interval '15 minutes'),
 'Reserve monitor is stale. Verify coverage before processing payouts.'
 union all select 'payout_stale',exists(select 1 from public.gb_auto_payout_config where singleton and enabled)
 and not exists(select 1 from public.gb_auto_monitor where singleton and checked>=stamp-interval '5 minutes'),
 'Automatic payout monitor is stale. Review withdrawal status; never resend an uncertain payment.'
 loop
  select s.active into prior from public.gb_ops_alert_state s where signal=r.signal;
  insert into public.gb_ops_alert_state as s(signal,active,checked_at,changed_at) values(r.signal,r.active,stamp,stamp)
  on conflict(signal) do update set active=excluded.active,checked_at=stamp,changed_at=case when s.active is distinct from excluded.active then stamp else s.changed_at end;
  if r.active and prior is distinct from true then
   perform public.tb_alert(8176178257,r.message); emitted:=emitted+1;
  end if;
 end loop;
 delete from public.gb_ton_usage_hour where hour_at<stamp-interval '90 days';
 return emitted;
end $$;
revoke all on function public.gb_record_ton_read(text,text),public.gb_ops_report(bigint),public.gb_ops_scan() from public,anon,authenticated,service_role;
grant execute on function public.gb_record_ton_read(text,text),public.gb_ops_report(bigint) to service_role;
notify pgrst,'reload schema';