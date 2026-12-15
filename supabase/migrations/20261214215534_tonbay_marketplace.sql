-- Requires db/exchange.sql, db/insights.sql and db/manual-transfer.sql.
create table public.tb_quotes(
 seq bigint generated always as identity primary key,
 gift uuid not null references public.tonbay_gifts,
 recorded timestamptz not null default clock_timestamp(),
 price bigint, kind text not null
);
create index tb_quotes_history on public.tb_quotes(gift,recorded desc,seq desc);
create index tb_quotes_recent on public.tb_quotes(recorded desc);
create table public.tb_watches(
 person bigint not null references public.tb_members(uid),
 collection text not null, target bigint not null check(target between 1 and 10000000000000),
 primary key(person,collection)
);
create index tb_watches_collection on public.tb_watches(collection,target);
create table public.tb_ticks(token uuid primary key, expires timestamptz not null);
alter table public.tb_ticks enable row level security;
alter table public.tb_quotes enable row level security;
alter table public.tb_watches enable row level security;
revoke all on public.tb_ticks,public.tb_quotes,public.tb_watches from public,anon,authenticated,service_role;
grant select,delete on public.tb_ticks to service_role;
grant select,insert on public.tb_quotes to service_role;
grant select,insert,update(target),delete on public.tb_watches to service_role;
alter table public.tonbay_gifts add column inspect_at timestamptz default now(), add column unlock_time bigint;
create index tb_inspect_due on public.tonbay_gifts(inspect_at) where inspect_at is not null and delivery='stored' and offer is null;

-- No fabricated historical prices for pre-existing listings.
insert into public.tb_quotes(gift,price,kind) select id,price,'baseline' from public.tonbay_gifts where offer is not null;

create function public.tb_quote_event() returns trigger language plpgsql security invoker set search_path='' as $$
declare label text:=coalesce(nullif(new.traits->>'collection',''),split_part(new.slug,'-',1));
begin
 if old.price is not distinct from new.price then return new; end if;
 insert into public.tb_quotes(gift,price,kind) values(new.id,new.price,
   case when new.price is null then 'removed' when old.price is null then 'listed' else 'updated' end);
 if new.price is not null and (old.price is null or new.price<old.price) then
   with fired as (
     delete from public.tb_watches w using public.tb_members m
     where w.person=m.uid and m.alerts and w.collection=label and w.target>=new.price
     returning w.person
   )
   insert into public.tb_alerts(recipient,body)
   select person,'Price alert · '||new.slug||' listed at '||trim_scale(new.price::numeric/1000000000)||' TON'
     from fired;
 end if;
 return new;
end $$;
create trigger tb_record_price after update of price on public.tonbay_gifts
 for each row execute function public.tb_quote_event();

create function public.tb_watch(who bigint,label text,ceiling bigint)
returns text language plpgsql security invoker set search_path='' as $$
begin
 if who is null or who<=0 or label is null or length(label) not between 1 and 120 then return 'invalid'; end if;
 perform pg_advisory_xact_lock(who);
 if ceiling is null then
   delete from public.tb_watches where person=who and collection=label;
   return 'ok';
 end if;
 if not exists(select from public.tb_members where uid=who and alerts) then return 'disabled'; end if;
 if ceiling not between 1 and 10000000000000 or not exists(
   select from public.tonbay_gifts where offer is not null
     and coalesce(nullif(traits->>'collection',''),split_part(slug,'-',1))=label
   having min(price)>ceiling
 ) then return 'floor'; end if;
 if (select count(*) from public.tb_watches where person=who)>=25 and not exists(
   select from public.tb_watches where person=who and collection=label
 ) then return 'limit'; end if;
 insert into public.tb_watches(person,collection,target) values(who,label,ceiling)
 on conflict(person,collection) do update set target=excluded.target;
 return 'ok';
end $$;

-- Validate the complete cart while holding the same spending lock as bids and payouts.
create function public.tb_checkout(person bigint,items jsonb)
returns text language plpgsql security invoker set search_path='' as $$
declare count_items int; line record; total bigint:=0; result text;
begin
 if person is null or person<=0 or jsonb_typeof(items) is distinct from 'array' then return 'invalid'; end if;
 count_items:=jsonb_array_length(items);
 if count_items not between 1 and 10 or (select count(distinct x.id) from jsonb_to_recordset(items) x(id uuid))<>count_items then return 'invalid'; end if;
 perform pg_advisory_xact_lock(person);
 perform g.id from public.tonbay_gifts g join jsonb_to_recordset(items) x(id uuid,offer uuid,nano bigint)
 on x.id=g.id where g.offer=x.offer and g.price=x.nano and g.delivery='stored' and g.owner_id<>person
 order by g.id for update of g;
 if not found then return 'stale'; end if;
 get diagnostics count_items = row_count;
 if count_items<>jsonb_array_length(items) then return 'stale'; end if;
 select sum(nano) into total from jsonb_to_recordset(items) x(nano bigint);
 if public.tonbay_available(person)<total then return 'insufficient'; end if;
 for line in select * from jsonb_to_recordset(items) x(id uuid,offer uuid,nano bigint) order by id loop
   result:=public.tonbay_trade(person,line.id,'buy',line.offer,line.nano);
   if result is distinct from 'ok' then raise exception 'Cart changed'; end if;
 end loop;
 return 'ok';
end $$;

create function public.tb_pulse() returns jsonb language sql stable security invoker set search_path='' as $$
 with previous as (
  select distinct on(gift) gift,price from public.tb_quotes
  where recorded<=now()-interval '24 hours' order by gift,recorded desc,seq desc
 ), floors as (
  select coalesce(nullif(g.traits->>'collection',''),split_part(g.slug,'-',1)) as name,
    min(g.price) as floor,min(p.price) as prior
  from public.tonbay_gifts g left join previous p on g.id=p.gift
  where g.price is not null or p.price is not null group by 1 having min(g.price)>0
 ), trending as (
  select g.slug,count(*) sales,sum(t.price) volume
  from public.tonbay_trades t join public.tonbay_gifts g on g.id=t.gift_id
  where t.sold_at>=now()-interval '24 hours'
  group by g.slug order by sales desc,volume desc,g.slug limit 10
 ), recent as (
  (select gift,recorded as at_time,kind,price from public.tb_quotes
    where kind in ('listed','updated') order by recorded desc limit 40)
  union all
  (select gift_id,sold_at,'sold',price from public.tonbay_trades order by sold_at desc limit 40)
  order by at_time desc limit 40
 )
 select jsonb_build_object(
   'revision',(select max(seq)::text from public.tb_quotes),
   'trending',coalesce((select jsonb_agg(jsonb_build_object('slug',slug,'sales',sales,'nano',volume::text)
     order by sales desc,volume desc,slug) from trending),'[]'),
   'floors',coalesce((select jsonb_agg(jsonb_build_object('name',name,'floor',floor,
     'change',round(100*(floor-prior)::numeric/prior,2)) order by name) from floors),'[]'),
   'events',coalesce((select jsonb_agg(jsonb_build_object('slug',g.slug,'id',g.id,'traits',g.traits,'at',r.at_time,'kind',r.kind,
     'nano',r.price) order by r.at_time desc) from recent r join public.tonbay_gifts g on g.id=r.gift),'[]'))
$$;

-- Worker receives only an expiring, single-use ticket. No bot or service keys in SQL.
create function public.tb_take_tick(ticket uuid) returns boolean language plpgsql security invoker set search_path='' as $$
begin
 delete from public.tb_ticks where token=ticket and expires>now();
 return found;
end $$;
create function public.tb_inspected(item uuid,person bigint,next_date bigint,transferable boolean,rarities jsonb)
returns boolean language plpgsql security invoker set search_path='' as $$
declare g public.tonbay_gifts%rowtype; locked boolean:=coalesce(next_date>extract(epoch from now()),false);
begin
 select * into g from public.tonbay_gifts where id=item and owner_id=person and inspect_at<=now()
 and delivery='stored' and offer is null for update;
 if not found then return false; end if;
 if g.unlock_time is not null and not locked and transferable then
   perform public.tb_alert(person,g.slug||' · Transfer unlocked. Open Storage to sell or withdraw.');
 end if;
 update public.tonbay_gifts set traits=traits||rarities,
   unlock_time=case when locked then next_date when not transferable then g.unlock_time end,
   inspect_at=case when locked then to_timestamp(next_date)
     when not transferable and g.unlock_time is not null then now()+interval '1 hour' end
   where id=item;
 return true;
end $$;

do $$
declare f regprocedure;
begin
 for f in select oid::regprocedure from pg_proc where pronamespace='public'::regnamespace and proname in
 ('tb_quote_event','tb_watch','tb_checkout','tb_pulse','tb_take_tick','tb_inspected') loop
   execute format('revoke all on function %s from public,anon,authenticated',f);
   execute format('grant execute on function %s to service_role',f);
 end loop;
end $$;
notify pgrst,'reload schema';
