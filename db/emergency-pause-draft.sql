-- Draft: test in staging before production activation.
begin;
create table public.tb_trading_control (
 singleton boolean primary key default true check(singleton),
 paused boolean not null default false,
 changed_at timestamptz not null default now()
);
insert into public.tb_trading_control(singleton) values(true);
alter table public.tb_trading_control enable row level security;
revoke all on public.tb_trading_control from public,anon,authenticated;
grant select,update on public.tb_trading_control to service_role;
create function public.tb_set_trading_pause(actor bigint, stop boolean)
returns boolean language plpgsql security invoker set search_path='' as $$
begin
 if actor is distinct from 8176178257 or stop is null then raise exception 'Forbidden'; end if;
 update public.tb_trading_control set paused=stop,changed_at=now() where singleton;
 return stop;
end $$;
create function public.tb_guard_trade() returns trigger language plpgsql security invoker set search_path='' as $$
declare stopped boolean;
begin
 select paused into stopped from public.tb_trading_control where singleton for share;
 if stopped is distinct from false then raise exception 'Trading paused'; end if;
 return new;
end $$;
create trigger tb_pause_sales before insert on public.tonbay_trades for each row execute function public.tb_guard_trade();
create trigger tb_pause_new_bids before insert on public.tb_bids for each row execute function public.tb_guard_trade();
create trigger tb_pause_listing before update of offer on public.tonbay_gifts for each row
when (new.offer is not null and new.offer is distinct from old.offer)
execute function public.tb_guard_trade();
revoke all on function public.tb_set_trading_pause(bigint,boolean),public.tb_guard_trade() from public,anon,authenticated;
grant execute on function public.tb_set_trading_pause(bigint,boolean),public.tb_guard_trade() to service_role;
commit;
-- Add equivalent guard to collection offer creation when that feature is activated.
-- Verify concurrent pause vs sale, bid acceptance, listing edits, cancellation,
-- and withdrawals in staging. No production activation in this draft.
