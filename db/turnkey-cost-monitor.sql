-- Monitoring only: does not authorize, block, retry or initiate signing.
create table public.gb_turnkey_budget(singleton boolean primary key default true check(singleton), cents integer not null default 1000 check(cents between 100 and 100000));
insert into public.gb_turnkey_budget(singleton,cents) values(true,1000);
create table public.gb_turnkey_usage_month(
 month_utc date primary key check(extract(day from month_utc)=1),
 baseline integer not null default 0 check(baseline>=0),
 baseline_observed_at timestamptz,
 attempts bigint not null default 0 check(attempts>=0),
 completed bigint not null default 0 check(completed>=0 and completed<=attempts),
 warned_level integer not null default 0 check(warned_level in (0,80,100)),
 last_attempt_at timestamptz
);
alter table public.gb_turnkey_budget enable row level security;
alter table public.gb_turnkey_usage_month enable row level security;
revoke all on public.gb_turnkey_budget,public.gb_turnkey_usage_month from public,anon,authenticated,service_role;
grant select,update on public.gb_turnkey_budget to service_role;
grant select,insert,update on public.gb_turnkey_usage_month to service_role;
create function public.gb_record_turnkey_sign(completed_ok boolean)
returns boolean language plpgsql security invoker set search_path='' as $$
declare stamp timestamptz:=clock_timestamp();
begin
 if completed_ok is null then raise exception 'Invalid outcome'; end if;
 insert into public.gb_turnkey_usage_month as m(month_utc,attempts,completed,last_attempt_at)
 values((date_trunc('month',stamp,'UTC') at time zone 'UTC')::date,1,case when completed_ok then 1 else 0 end,stamp)
 on conflict(month_utc) do update set attempts=m.attempts+1,completed=m.completed+excluded.completed,last_attempt_at=stamp;
 return true;
end $$;
create function public.gb_turnkey_report(person bigint,new_budget integer default null)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare m public.gb_turnkey_usage_month%rowtype; budget integer; period date:=(date_trunc('month',now(),'UTC') at time zone 'UTC')::date; estimate bigint;
begin
 if person is distinct from 8176178257 then raise exception 'Forbidden'; end if;
 if new_budget is not null then
  if new_budget<100 or new_budget>100000 then raise exception 'Budget must be $1–$1000'; end if;
  update public.gb_turnkey_budget set cents=new_budget where singleton;
 end if;
 select cents into strict budget from public.gb_turnkey_budget where singleton;
 select * into m from public.gb_turnkey_usage_month where month_utc=period;
 estimate:=greatest(0,coalesce(m.baseline,0)+coalesce(m.attempts,0)-25)*10;
 return jsonb_build_object('month',period,'baseline',coalesce(m.baseline,0),'baselineObservedAt',m.baseline_observed_at,'attempts',coalesce(m.attempts,0),'completed',coalesce(m.completed,0),'uncertain',coalesce(m.attempts,0)-coalesce(m.completed,0),'estimateCents',estimate,'budgetCents',budget,'level',case when estimate>=budget then 100 when estimate*5>=budget*4 then 80 else 0 end,'lastAttemptAt',m.last_attempt_at);
end $$;
-- Scheduler owner only; notifications are deduplicated per UTC month and level.
create function public.gb_turnkey_budget_scan()
returns integer language plpgsql security invoker set search_path='' as $$
declare m public.gb_turnkey_usage_month%rowtype; budget integer; estimate bigint; level integer; period date:=(date_trunc('month',now(),'UTC') at time zone 'UTC')::date;
begin
 select * into m from public.gb_turnkey_usage_month where month_utc=period for update;
 if not found then return 0; end if;
 select cents into strict budget from public.gb_turnkey_budget where singleton;
 estimate:=greatest(0,m.baseline+m.attempts-25)*10;
 level:=case when estimate>=budget then 100 when estimate*5>=budget*4 then 80 else 0 end;
 if level<=m.warned_level then return 0; end if;
 perform public.tb_alert(8176178257,format('Turnkey PAYG: estimated signing cost has reached %s%% of monthly budget (%s USD estimated, %s USD budget). Check Turnkey Billing. No withdrawal was blocked.',level,to_char(estimate/100.0,'FM999999990.00'),to_char(budget/100.0,'FM999999990.00')));
 update public.gb_turnkey_usage_month set warned_level=level where month_utc=period;
 return 1;
end $$;
revoke all on function public.gb_record_turnkey_sign(boolean),public.gb_turnkey_report(bigint,integer),public.gb_turnkey_budget_scan() from public,anon,authenticated,service_role;
grant execute on function public.gb_record_turnkey_sign(boolean),public.gb_turnkey_report(bigint,integer) to service_role;
notify pgrst,'reload schema';
