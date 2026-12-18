-- Service-only distributed admission counters. No financial tables are modified.
create table public.gb_api_limits (
 actor bigint not null check(actor>0),
 scope text not null check(scope in ('ton-state','ton-create','ton-check','gift-read','member-hub')),
 minute_at timestamptz not null,
 hits integer not null check(hits>0),
 utc_day date not null,
 admitted bigint not null check(admitted>=0),
 blocked bigint not null check(blocked>=0),
 primary key(actor,scope)
);
alter table public.gb_api_limits enable row level security;
revoke all on public.gb_api_limits from public,anon,authenticated,service_role;
grant select,insert,update on public.gb_api_limits to service_role;
create index gb_api_limits_day on public.gb_api_limits(utc_day,scope);
create function public.gb_protection_take(person bigint,bucket text)
returns boolean language plpgsql security invoker set search_path='' as $$
declare cap integer; stamp timestamptz:=clock_timestamp(); minute_key timestamptz; day_key date; permitted boolean;
begin
 cap:=case bucket when 'ton-state' then 30 when 'ton-create' then 8 when 'ton-check' then 60 when 'gift-read' then 20 when 'member-hub' then 20 else null end;
 if person is null or person<=0 or cap is null then raise exception 'Invalid protection request'; end if;
 minute_key:=date_trunc('minute',stamp);
 day_key:=(stamp at time zone 'UTC')::date;
 insert into public.gb_api_limits as l(actor,scope,minute_at,hits,utc_day,admitted,blocked)
 values(person,bucket,minute_key,1,day_key,1,0)
 on conflict(actor,scope) do update set
 hits=case when l.minute_at<excluded.minute_at then 1 else least(l.hits+1,1000000000) end,
 minute_at=greatest(l.minute_at,excluded.minute_at),
 utc_day=greatest(l.utc_day,excluded.utc_day),
 admitted=(case when l.utc_day<excluded.utc_day then 0 else l.admitted end)+case when l.minute_at<excluded.minute_at or l.hits<cap then 1 else 0 end,
 blocked=(case when l.utc_day<excluded.utc_day then 0 else l.blocked end)+case when l.minute_at<excluded.minute_at or l.hits<cap then 0 else 1 end
 returning hits<=cap into permitted;
 return permitted;
end $$;
create function public.gb_protection_report(person bigint,from_day date,to_day date)
returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare today date:=(now() at time zone 'UTC')::date;
begin
 if person is distinct from 8176178257 then raise exception 'Forbidden'; end if;
 if from_day is null or to_day is null or to_day<=from_day or to_day-from_day>90 or to_day>today+1 then raise exception 'Invalid period'; end if;
 return jsonb_build_object('day',today,
 'usage',coalesce((select jsonb_agg(x order by x.scope) from (select scope,sum(admitted)::text admitted,sum(blocked)::text blocked from public.gb_api_limits where utc_day=today group by scope)x),'[]'::jsonb),
 'registrations',(select count(*) from public.tb_members m join public.tb_members i on i.uid=m.inviter where m.uid<>m.inviter and i.joined<=m.joined and m.joined>=from_day::timestamp at time zone 'UTC' and m.joined<to_day::timestamp at time zone 'UTC'),
 'leaders',coalesce((select jsonb_agg(x order by x.rank,x.inviter) from (select dense_rank() over(order by count(*) desc) rank,m.inviter::text inviter,count(*) registrations from public.tb_members m join public.tb_members i on i.uid=m.inviter where m.uid<>m.inviter and i.joined<=m.joined and m.joined>=from_day::timestamp at time zone 'UTC' and m.joined<to_day::timestamp at time zone 'UTC' group by m.inviter order by count(*) desc,m.inviter limit 25)x),'[]'::jsonb),
 'bursts',coalesce((select jsonb_agg(x order by x.registrations desc,x.inviter) from (select m.inviter::text inviter,date_trunc('hour',m.joined at time zone 'UTC') hour_utc,count(*) registrations from public.tb_members m where m.inviter is not null and m.uid<>m.inviter and m.joined>=from_day::timestamp at time zone 'UTC' and m.joined<to_day::timestamp at time zone 'UTC' group by m.inviter,date_trunc('hour',m.joined at time zone 'UTC') having count(*)>=5 order by count(*) desc,m.inviter limit 25)x),'[]'::jsonb));
end $$;
revoke all on function public.gb_protection_take(bigint,text),public.gb_protection_report(bigint,date,date) from public,anon,authenticated;
grant execute on function public.gb_protection_take(bigint,text),public.gb_protection_report(bigint,date,date) to service_role;
notify pgrst,'reload schema';