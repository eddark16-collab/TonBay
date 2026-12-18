-- Read-only campaign review. Set BOTH UTC boundaries to approved contest rules.
-- Counts unique registered Telegram IDs, not clicks or verified unique humans.
-- No automatic award. Manually review ties and suspicious accounts.
with bounds as (select null::timestamptz as starts, null::timestamptz as ends),
valid as (select m.uid,m.inviter,m.joined from public.tb_members m join public.tb_members i on i.uid=m.inviter cross join bounds b where b.starts<b.ends and m.joined>=b.starts and m.joined<b.ends and m.uid<>m.inviter and i.joined<=m.joined),
counts as (select inviter,count(*) as registrations from valid group by inviter)
select dense_rank() over(order by registrations desc) as rank,inviter,registrations from counts order by rank,inviter;
