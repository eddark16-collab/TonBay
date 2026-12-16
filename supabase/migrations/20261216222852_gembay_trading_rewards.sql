-- Acquisition ledger. Cash purchases carry their paid price to the next sale.
-- A swap, prize or other non-cash ownership change breaks the chain.
create table public.gb_lots(
 seq bigint generated always as identity primary key, gift uuid not null references public.tonbay_gifts(id),
 holder bigint not null, paid bigint, sale uuid unique references public.tonbay_trades(offer), seller_cost bigint
);
alter table public.gb_lots enable row level security;
revoke all on public.gb_lots from public,anon,authenticated,service_role;
grant select,insert on public.gb_lots to service_role;
create index gb_lots_last on public.gb_lots(gift,seq desc);
-- Hold writes briefly so that the backfill and trigger hand-off are atomic.
lock table public.tonbay_gifts,public.tonbay_trades in share row exclusive mode;
insert into public.gb_lots(gift,holder,paid,sale,seller_cost)
 select gift_id,buyer,price,offer,case when previous_owner=seller and previous_at<sold_at and not exists(
  select 1 from public.tb_deals d where d.kind='swap' and d.state='complete' and gift_id in (d.item,d.wanted)
 ) then previous_price end
 from (select t.*,lag(price) over w previous_price,lag(buyer) over w previous_owner,lag(sold_at) over w previous_at
  from public.tonbay_trades t window w as(partition by gift_id order by sold_at,offer)) old
 order by sold_at,offer;
insert into public.gb_lots(gift,holder)
 select g.id,g.owner_id from public.tonbay_gifts g where exists(
  select 1 from public.tb_deals d where d.state='complete' and d.kind='swap' and g.id in (d.item,d.wanted))
  or exists(select from public.tb_prize_hold p where p.item=g.id and p.delivered is not null);
create function public.gb_track_cost() returns trigger language plpgsql security invoker set search_path='' as $$
declare last_lot public.gb_lots%rowtype;
begin
 if tg_table_name='tonbay_trades' then
  select * into last_lot from public.gb_lots where gift=new.gift_id order by seq desc limit 1;
  insert into public.gb_lots(gift,holder,paid,sale,seller_cost)
   values(new.gift_id,new.buyer,new.price,new.offer,case when last_lot.holder=new.seller then last_lot.paid end);
 else
  select * into last_lot from public.gb_lots where gift=new.id order by seq desc limit 1;
  if last_lot.holder is distinct from new.owner_id then
   insert into public.gb_lots(gift,holder) values(new.id,new.owner_id);
  end if;
 end if;
 return new;
end $$;
create trigger gb_cost_trade after insert on public.tonbay_trades for each row execute function public.gb_track_cost();
create trigger gb_cost_transfer after update of owner_id on public.tonbay_gifts for each row
 when(old.owner_id<>new.owner_id) execute function public.gb_track_cost();

create function public.gb_pnl(person bigint, days integer, page_no integer) returns jsonb
language sql stable security invoker set search_path='' as $$
with s as(
 select g.slug,t.sold_at,t.offer,t.price,t.fee,l.seller_cost as cost,t.price-t.fee-l.seller_cost as net
 from public.tonbay_trades t join public.tonbay_gifts g on g.id=t.gift_id left join public.gb_lots l on l.sale=t.offer
 where t.seller=person and (days=0 or t.sold_at>=now()-make_interval(days=>days))
), page as(select * from s order by sold_at desc,offer desc limit 20 offset 20*page_no)
select jsonb_build_object('profit',sum(net)::text,'cost',sum(cost)::text,'fees',sum(fee)::text,
 'sales',count(*),'known',count(cost),'wins',count(*) filter(where net>0),
 'rows',(select coalesce(jsonb_agg(jsonb_build_object('slug',slug,'at',sold_at,'price',price::text,
   'fee',fee::text,'cost',cost::text,'net',net::text) order by sold_at desc,offer desc),'[]') from page)) from s
$$;

-- Group by the invariant Telegram slug prefix, independently of translations.
create index gb_collection_key on public.tonbay_gifts(lower(split_part(slug,'-',1)));
create function public.gb_analysis(person bigint,item uuid,days integer) returns jsonb
language sql stable security invoker set search_path='' as $$
with target as (
 select * from public.tonbay_gifts where id=item and delivery<>'delivered' and (owner_id=person or exists(select from public.gb_open_listings where id=item))
), related as (
 select g.id,g.traits->>'model' model,case when g.offer is not null and g.delivery='stored' and not exists(
  select from public.gb_shields where uid=g.owner_id and until_at>now()) then g.price end as price
 from public.tonbay_gifts g where lower(split_part(g.slug,'-',1))=(select lower(split_part(slug,'-',1)) from target)
), trades as (
 select t.sold_at,t.price,t.gift_id,t.buyer,r.model,t.offer,t.sold_at>=now()-make_interval(days=>days) as recent
 from public.tonbay_trades t join related r on t.gift_id=r.id where t.sold_at>=now()-make_interval(days=>2*days)
), basis as (select * from public.gb_lots where gift=item order by seq desc limit 1)
select jsonb_build_object('slug',g.slug,'owned',g.owner_id=person,
 'collection',coalesce(g.traits->>'collection',split_part(g.slug,'-',1)),'model',g.traits->>'model',
 'rarity',g.traits->'rarity','ask',g.price::text,'feeBps',public.tb_fee_bps(person),
 'cost',case when g.owner_id=person then (select paid::text from basis where holder=person) end,
 'floor',(select min(price)::text from related),'listed',(select count(price) from related),
 'modelFloor',(select min(price)::text from related where model=g.traits->>'model'),
 'sales',(select count(*) from trades where recent),'buyers',(select count(distinct buyer) from trades where recent),
 'volume',(select coalesce(sum(price),0)::text from trades where recent),
 'priorVolume',(select coalesce(sum(price),0)::text from trades where not recent),
 'median',(select round(avg(price))::text from (
   select price,row_number() over(order by price) n,count(*) over() total from trades where recent
 ) ranked where n in ((total+1)/2,(total+2)/2)),
 'high',(select max(price)::text from trades where recent),'low',(select min(price)::text from trades where recent),
 'trend',(select coalesce(jsonb_agg(jsonb_build_array(day,n,volume::text) order by day),'[]')
   from (select (sold_at at time zone 'utc')::date as day,count(*) n,sum(price) volume from trades where recent group by 1) q),
 'history',(select coalesce(jsonb_agg(jsonb_build_array(sold_at,price::text) order by sold_at desc,offer desc),'[]')
   from (select sold_at,price,offer from public.tonbay_trades where gift_id=item order by sold_at desc,offer desc limit 25)x)
) from target g
$$;

-- Keep the existing Club points balance as XP, including check-in and quiz.
create table public.gb_missions(
 uid bigint not null, day date not null, task text not null check(task in ('daily','quiz','star','watch')),
 xp integer not null check(xp>0), primary key(uid,day,task)
);
alter table public.gb_missions enable row level security;
revoke all on public.gb_missions from public,anon,authenticated,service_role;
grant select,insert on public.gb_missions to service_role;
create index gb_missions_period on public.gb_missions(day,uid);
insert into public.gb_missions select uid,last_daily,'daily',10 from public.tb_beta where last_daily is not null;
insert into public.gb_missions select uid,last_quiz,'quiz',5 from public.tb_beta where last_quiz is not null;
create function public.gb_earn() returns trigger language plpgsql security invoker set search_path='' as $$
declare today date:=(now() at time zone 'utc')::date; mission text; award integer;
begin
 if tg_table_name='tb_beta' then
  if new.last_daily=today and old.last_daily is distinct from today then
   insert into public.gb_missions values(new.uid,today,'daily',10) on conflict do nothing;
  end if;
  if new.last_quiz=today and old.last_quiz is distinct from today then
   insert into public.gb_missions values(new.uid,today,'quiz',5) on conflict do nothing;
  end if;
  return new;
 end if;
 if not exists(select from public.tonbay_gifts where id=new.gift and delivery='stored' and offer is not null and owner_id<>new.uid) then return new; end if;
 mission:=case when tg_table_name='tb_favorites' then 'star' else 'watch' end;
 award:=case when mission='star' then 5 else 10 end;
 insert into public.gb_missions values(new.uid,today,mission,award) on conflict do nothing;
 if found then
  insert into public.tb_beta(uid,points) values(new.uid,award)
   on conflict(uid) do update set points=public.tb_beta.points+excluded.points;
 end if;
 return new;
end $$;
create trigger gb_checkin after update of last_daily,last_quiz on public.tb_beta for each row execute function public.gb_earn();
create trigger gb_star after insert on public.tb_favorites for each row execute function public.gb_earn();
create trigger gb_watch after insert or update of target on public.tb_price_watch for each row execute function public.gb_earn();
create function public.gb_rewards(person bigint) returns jsonb language sql stable security invoker set search_path='' as $$
 with today as(select (now() at time zone 'utc')::date d), active as(
  select distinct day from public.gb_missions where uid=person and task='daily'
 ), streak as(select day, max(day) over () latest,row_number() over(order by day desc)::int n from active)
 select jsonb_build_object('xp',coalesce((select points from public.tb_beta where uid=person),0),
  'streak',(select count(*) from streak where latest>=d-1 and day=latest-(n-1)),
  'day',d,'earned',coalesce((select jsonb_object_agg(task,xp) from public.gb_missions where uid=person and day=d),'{}'))
 from today
$$;

create function public.gb_leaders(person bigint,period_name text,side text) returns jsonb
language sql stable security invoker set search_path='' as $$
with cutoff as(select date_trunc(period_name,now(),'UTC') since), legs as(
 select buyer as member,price as amount from public.tonbay_trades,cutoff where sold_at>=since and side in ('all','buyers')
 union all select seller,price from public.tonbay_trades,cutoff where sold_at>=since and side in ('all','sellers')
 union all select uid,xp from public.gb_missions,cutoff where day>=(since at time zone 'utc')::date and side='xp'
), ranks as (
 select member, left(m.code::text,8) as tag,sum(amount) score,count(*) n,
  rank() over(order by sum(amount) desc) pos
 from legs join public.tb_members m on m.uid=member group by member,m.code
), page as(select * from ranks order by score desc,tag limit 100)
select jsonb_build_object('position',(select pos from ranks where member=person),
 'total',(select count(*) from ranks),
 'rows',coalesce((select jsonb_agg(jsonb_build_object('tag',tag,'rank',pos,'mine',member=person,
  'score',score::text,'count',n) order by score desc,tag) from page),'[]'))
$$;
revoke all on function public.gb_track_cost(),public.gb_pnl(bigint,integer,integer),public.gb_analysis(bigint,uuid,integer),
 public.gb_earn(),public.gb_rewards(bigint),public.gb_leaders(bigint,text,text) from public,anon,authenticated;
grant execute on function public.gb_track_cost(),public.gb_pnl(bigint,integer,integer),public.gb_analysis(bigint,uuid,integer),
 public.gb_earn(),public.gb_rewards(bigint),public.gb_leaders(bigint,text,text) to service_role;

-- Keep the legacy portfolio and price inspector consistent with the ledger and lock.
create or replace function public.tb_overview(person bigint)
returns jsonb language sql stable security invoker set search_path='' as $$
with catalog as (
 select g.id,g.owner_id,g.delivery,a.price,coalesce(nullif(g.traits->>'collection',''),split_part(g.slug,'-',1)) as collection
 from public.tonbay_gifts g left join public.gb_open_listings a on a.id=g.id
), hot as (
 select collection,count(*) as sales,sum(t.price) as volume
 from public.tonbay_trades t join catalog c on c.id=t.gift_id
 where sold_at>=now()-interval '24 hours'
 group by collection order by volume desc,sales desc,collection limit 10
), floors as (
 select collection,min(price) as floor from catalog
 where delivery='stored' and price is not null group by collection
), holdings as (
 select c.id,f.floor from catalog c left join floors f using(collection)
 where c.owner_id=person and c.delivery<>'delivered'
), sales as (
 select t.price-t.fee as proceeds,l.seller_cost as cost
 from public.tonbay_trades t left join public.gb_lots l on l.sale=t.offer where t.seller=person
)
select jsonb_build_object(
 'hot',coalesce((select jsonb_agg(jsonb_build_object('name',collection,'sales',sales,'nano',volume::text) order by volume desc,sales desc,collection) from hot),'[]'),
 'count',(select count(*) from holdings),
 'priced',(select count(floor) from holdings),
 'estimate',(select sum(floor)::text from holdings),
 'proceeds',(select coalesce(sum(proceeds),0)::text from sales),
 'profit',(select sum(proceeds-cost)::text from sales),
 'unknown',(select count(*) from sales where cost is null)
)
$$;
create or replace function public.tb_prices(person bigint,item uuid)
returns jsonb language sql stable security invoker set search_path='' as $$
with target as (
 select g.id,coalesce(nullif(g.traits->>'collection',''),split_part(g.slug,'-',1)) as collection
 from public.tonbay_gifts g left join public.gb_open_listings a on a.id=g.id where g.id=item and g.delivery<>'delivered' and (g.owner_id=person or a.offer is not null)
), related as (
 select g.id,a.price from public.tonbay_gifts g left join public.gb_open_listings a on a.id=g.id join target t
 on coalesce(nullif(g.traits->>'collection',''),split_part(g.slug,'-',1))=t.collection
), points as (
 select sold_at,price,offer from public.tonbay_trades where gift_id=item
 order by sold_at desc,offer desc limit 50
), history as (
 select sold_at,t.price,t.offer from public.tonbay_trades t join related r on r.id=t.gift_id
 order by sold_at desc,t.offer desc limit 50
)
select jsonb_build_object(
 'floor',(select min(price) from related),
 'gift',coalesce((select jsonb_agg(jsonb_build_array(sold_at,price) order by sold_at,offer) from points),'[]'),
 'collection',coalesce((select jsonb_agg(jsonb_build_array(sold_at,price) order by sold_at,offer) from history),'[]')
) from target
$$;
revoke all on function public.tb_overview(bigint),public.tb_prices(bigint,uuid) from public,anon,authenticated;
grant execute on function public.tb_overview(bigint),public.tb_prices(bigint,uuid) to service_role;
-- Polling must refresh listings on both lock and automatic expiry.
create or replace function public.tb_watch(who bigint,label text,ceiling bigint)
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
   select from public.gb_open_listings where offer is not null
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

create or replace function public.tb_pulse() returns jsonb language sql stable security invoker set search_path='' as $$
 with previous as (
  select distinct on(gift) gift,price from public.tb_quotes
  where recorded<=now()-interval '24 hours' order by gift,recorded desc,seq desc
 ), floors as (
  select coalesce(nullif(g.traits->>'collection',''),split_part(g.slug,'-',1)) as name,
    min(a.price) as floor,min(p.price) as prior
  from public.tonbay_gifts g left join public.gb_open_listings a on g.id=a.id left join previous p on g.id=p.gift
  where a.price is not null or p.price is not null group by 1 having min(a.price)>0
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
   'revision',md5(concat((select max(seq) from public.tb_quotes),'.',
      (select count(*) from public.gb_shields where until_at>now()),'.',
      (select max(started) from public.gb_shields where until_at>now()))),
   'trending',coalesce((select jsonb_agg(jsonb_build_object('slug',slug,'sales',sales,'nano',volume::text)
     order by sales desc,volume desc,slug) from trending),'[]'),
   'floors',coalesce((select jsonb_agg(jsonb_build_object('name',name,'floor',floor,
     'change',round(100*(floor-prior)::numeric/prior,2)) order by name) from floors),'[]'),
   'events',coalesce((select jsonb_agg(jsonb_build_object('slug',g.slug,'id',g.id,'traits',g.traits,'at',r.at_time,'kind',r.kind,
     'nano',r.price) order by r.at_time desc) from recent r join public.tonbay_gifts g on g.id=r.gift),'[]'))
$$;

revoke all on function public.tb_watch(bigint,text,bigint),public.tb_pulse() from public,anon,authenticated;
grant execute on function public.tb_watch(bigint,text,bigint),public.tb_pulse() to service_role;
create or replace function public.tb_market_report(page_no int) returns jsonb
language sql stable security invoker set search_path='' as $$
 with history as (
  select t.offer,t.price,t.sold_at,g.slug,g.id,g.traits
  from public.tonbay_trades t join public.tonbay_gifts g on g.id=t.gift_id
  order by t.sold_at desc,t.offer desc limit 15 offset (15*greatest(0,least(100000,page_no)))
 )
 select jsonb_build_object(
  'volume',coalesce(sum(price),0)::text,'sales',count(*),
  'dayVolume',coalesce(sum(price) filter(where sold_at>=now()-interval '24 hours'),0)::text,
  'daySales',count(*) filter(where sold_at>=now()-interval '24 hours'),
  'listed',(select count(*) from public.gb_open_listings),
  'history',coalesce((select jsonb_agg(jsonb_build_object('slug',h.slug,'id',h.id,'traits',h.traits,
      'nano',h.price::text,'at',h.sold_at) order by h.sold_at desc,h.offer desc) from history h),'[]'::jsonb))
 from public.tonbay_trades
$$;

revoke all on function public.tb_market_report(integer) from public,anon,authenticated;
grant execute on function public.tb_market_report(integer) to service_role;
notify pgrst,'reload schema';
