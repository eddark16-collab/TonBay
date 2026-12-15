create table public.tb_price_watch(uid bigint not null, gift uuid not null references public.tonbay_gifts(id) on delete cascade, target bigint not null check(target between 1 and 10000000000000), primary key(uid,gift));
alter table public.tb_price_watch enable row level security;
revoke all on public.tb_price_watch from public,anon,authenticated;
grant select,insert,update,delete on public.tb_price_watch to service_role;
create function public.tb_watch_price(person bigint,item uuid,nano bigint) returns text language plpgsql security invoker set search_path='' as $$ begin
perform pg_advisory_xact_lock(person);
if nano=0 then delete from public.tb_price_watch where uid=person and gift=item; return 'ok'; end if;
if nano not between 1 and 10000000000000 or not exists(select 1 from public.tonbay_gifts where id=item and offer is not null and owner_id<>person) then return 'invalid'; end if;
if not exists(select 1 from public.tb_members where uid=person and alerts) then return 'alerts_off'; end if;
if (select count(*) from public.tb_price_watch where uid=person)>=20 and not exists(select 1 from public.tb_price_watch where uid=person and gift=item) then return 'limit'; end if;
insert into public.tb_price_watch values(person,item,nano) on conflict(uid,gift) do update set target=excluded.target;
return 'ok'; end $$;
create function public.tb_watch_match() returns trigger language plpgsql security invoker set search_path='' as $$ begin
if new.offer is not null and new.delivery='stored' and new.price is not null then
with matched as (delete from public.tb_price_watch w where w.gift=new.id and w.target>=new.price and w.uid<>new.owner_id and exists(select 1 from public.tb_members m where m.uid=w.uid and m.alerts) returning uid)
insert into public.tb_alerts(recipient,body) select uid,'Price alert: '||new.slug||' is listed for '||(new.price::numeric/1000000000)::text||' TON.' from matched;
end if; return new; end $$;
create trigger tb_price_watch_match after update of price,offer on public.tonbay_gifts for each row execute function public.tb_watch_match();
revoke all on function public.tb_watch_price(bigint,uuid,bigint),public.tb_watch_match() from public,anon,authenticated;
grant execute on function public.tb_watch_price(bigint,uuid,bigint),public.tb_watch_match() to service_role;