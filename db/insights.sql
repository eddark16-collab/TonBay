create index if not exists tonbay_recent_sales on public.tonbay_trades(sold_at desc);
create index if not exists tonbay_gift_sales on public.tonbay_trades(gift_id,sold_at desc);

create or replace function public.tb_overview(person bigint)
returns jsonb language sql stable security invoker set search_path='' as $$
with catalog as (
 select id,owner_id,delivery,price,coalesce(nullif(traits->>'collection',''),split_part(slug,'-',1)) as collection
 from public.tonbay_gifts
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
 select t.price-t.fee as proceeds,(
 select p.price from public.tonbay_trades p where p.gift_id=t.gift_id
 and p.buyer=person and p.sold_at<t.sold_at order by p.sold_at desc,p.offer desc limit 1
 ) as cost from public.tonbay_trades t where t.seller=person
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
 select id,coalesce(nullif(traits->>'collection',''),split_part(slug,'-',1)) as collection
 from public.tonbay_gifts where id=item and delivery<>'delivered' and (owner_id=person or offer is not null)
), related as (
 select g.id,g.price from public.tonbay_gifts g join target t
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
notify pgrst,'reload schema';
