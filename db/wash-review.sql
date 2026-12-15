-- Review signals only; do not automatically punish users or alter balances.
-- Reciprocal trades of the same gift within 24 hours.
select a.gift_id,a.buyer,a.seller,count(*) as reciprocal_pairs
from public.tonbay_trades a join public.tonbay_trades b
on b.gift_id=a.gift_id and b.buyer=a.seller and b.seller=a.buyer
and b.sold_at>a.sold_at and b.sold_at<=a.sold_at+interval '24 hours'
where a.sold_at>=now()-interval '30 days'
group by a.gift_id,a.buyer,a.seller order by reciprocal_pairs desc;
-- Referral rewards where the recipient is also a trade participant.
select r.sale,r.recipient,r.amount,t.buyer,t.seller
from public.tb_rewards r join public.tonbay_trades t on t.offer=r.sale
where r.recipient in (t.buyer,t.seller);
