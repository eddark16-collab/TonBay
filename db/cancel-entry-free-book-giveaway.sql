-- Entry-free sponsored giveaway cancellation; keep historical hold and log.
begin;
CREATE OR REPLACE FUNCTION public.tb_cancel_book_giveaway(person bigint, expected uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
 c public.tb_campaign%rowtype;
 g public.tonbay_gifts%rowtype;
 h public.tb_prize_hold%rowtype;
 unavailable constant jsonb := '{"error":"Giveaway unavailable. Refresh Club."}'::jsonb;
begin
 if person is null or person<=0 or expected is null then return unavailable; end if;
 select * into c from public.tb_campaign where singleton for update;
 if c.round_id is distinct from expected or c.winner is not null or c.prize is distinct from 'TimelessBook-66007' then return unavailable; end if;
 select * into h from public.tb_prize_hold where round_id=expected;
 if h.round_id is null or h.sponsor is distinct from person or h.delivered is not null then return unavailable; end if;
 select * into g from public.tonbay_gifts where id=h.item for update;
 if g.id is null or g.slug is distinct from c.prize or g.owner_id is distinct from person or g.delivery is distinct from 'stored' or g.offer is not null then return unavailable; end if;
 if exists(select 1 from public.tb_entries where round_id=expected) then
   return jsonb_build_object('error','Cannot cancel: at least one participant has entered.');
 end if;
 -- Preserve the hold row as history; no entries + expired hold releases it from tb_held_prizes.
 update public.tb_prize_hold set closes=least(closes,now()) where round_id=expected;
 update public.tb_campaign set prize=null,round_id=null,closing=null,winner=null where singleton and round_id=expected;
 insert into public.tb_log(actor,event,ref) values(person,'prize.cancelled',expected);
 return jsonb_build_object('result','ok');
end $function$;
revoke all on function public.tb_cancel_book_giveaway(bigint,uuid) from public,anon,authenticated;
grant execute on function public.tb_cancel_book_giveaway(bigint,uuid) to service_role;
grant update(closes) on public.tb_prize_hold to service_role;
commit;
