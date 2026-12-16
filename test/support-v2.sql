-- Run on staging. All test rows are rolled back.
begin;
set local role service_role;
do $$ declare tid uuid; r jsonb; begin
 insert into public.gb_support_tickets(uid,category,body,event_id) values(9223372036854775000,'bug','smoke test',-9223372036854775000) returning id into tid;
 r:=public.gb_support_followup(9223372036854775001,tid,-9223372036854775001,'wrong owner'); if not r ? 'error' then raise exception 'ownership failed'; end if;
 r:=public.gb_support_followup(9223372036854775000,tid,-9223372036854775002,'followup'); if not r ? 'ok' then raise exception 'followup failed'; end if;
 r:=public.gb_support_followup(9223372036854775000,tid,-9223372036854775002,'followup'); if not r ? 'duplicate' then raise exception 'duplicate failed'; end if;
 update public.gb_support_tickets set answer='test reply',answered_at=now(),status='answered',priority='high',unread=false where id=tid;
 if (select count(*) from public.gb_support_messages where ticket=tid)<>3 then raise exception 'history failed'; end if;
 if (select count(*) from public.gb_support_audit where ticket=tid)<>2 then raise exception 'audit failed'; end if;
 perform public.gb_support_followup(9223372036854775000,tid,-9223372036854775003,'new message');
 if not (select unread from public.gb_support_tickets where id=tid) then raise exception 'unread failed'; end if;
 update public.gb_support_tickets set status='closed' where id=tid;
 r:=public.gb_support_followup(9223372036854775000,tid,-9223372036854775004,'closed'); if not r ? 'error' then raise exception 'close failed'; end if;
end $$;
rollback;
