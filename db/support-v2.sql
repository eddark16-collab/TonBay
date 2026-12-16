-- Support v2: additive schema, no financial changes.
create table public.gb_support_messages (
 id uuid primary key default gen_random_uuid(), ticket uuid not null references public.gb_support_tickets(id),
 sender text not null check(sender in ('customer','support')), body text not null check(length(body) between 1 and 3000),
 created timestamptz not null default now(), event_id bigint unique
);
create index gb_support_messages_ticket on public.gb_support_messages(ticket,created,id);
alter table public.gb_support_messages enable row level security;
revoke all on public.gb_support_messages from public,anon,authenticated,service_role;
grant select,insert on public.gb_support_messages to service_role;
alter table public.gb_support_tickets add column priority text not null default 'normal' check(priority in ('normal','high','urgent')), add column unread boolean not null default true;
grant update(priority,unread) on public.gb_support_tickets to service_role;
create table public.gb_support_audit (
 id uuid primary key default gen_random_uuid(), ticket uuid not null references public.gb_support_tickets(id),
 action text not null, created timestamptz not null default now()
);
alter table public.gb_support_audit enable row level security;
revoke all on public.gb_support_audit from public,anon,authenticated,service_role;
grant select,insert on public.gb_support_audit to service_role;
insert into public.gb_support_messages(ticket,sender,body,created) select id,'customer',body,created from public.gb_support_tickets where length(body)>0;
insert into public.gb_support_messages(ticket,sender,body,created) select id,'support',answer,coalesce(answered_at,created) from public.gb_support_tickets where length(answer)>0;
create function public.gb_support_record() returns trigger language plpgsql security invoker set search_path='' as $$
begin
 if tg_op='INSERT' then
 if length(new.body)>0 then insert into public.gb_support_messages(ticket,sender,body,created) values(new.id,'customer',new.body,new.created); end if;
 else
 if new.answer is not null and (new.answer is distinct from old.answer or new.answered_at is distinct from old.answered_at) then
 insert into public.gb_support_messages(ticket,sender,body) values(new.id,'support',new.answer);
 insert into public.gb_support_audit(ticket,action) values(new.id,'reply');
 end if;
 if new.status='closed' and old.status<>'closed' then insert into public.gb_support_audit(ticket,action) values(new.id,'close'); end if;
 if new.priority<>old.priority then insert into public.gb_support_audit(ticket,action) values(new.id,'priority:'||new.priority); end if;
 end if;
 return new;
end $$;
revoke all on function public.gb_support_record() from public,anon,authenticated;
grant execute on function public.gb_support_record() to service_role;
create trigger gb_support_record after insert or update on public.gb_support_tickets for each row execute function public.gb_support_record();
create function public.gb_support_followup(person bigint, item uuid, event bigint, details text) returns jsonb language plpgsql security invoker set search_path='' as $$
declare t public.gb_support_tickets%rowtype;
begin
 select * into t from public.gb_support_tickets where id=item and uid=person for update;
 if not found or t.status='closed' then return jsonb_build_object('error','Ticket unavailable or closed.'); end if;
 if length(trim(details)) not between 1 and 3000 then return jsonb_build_object('error','Invalid message.'); end if;
 if exists(select 1 from public.gb_support_messages where event_id=event) then return jsonb_build_object('duplicate',true); end if;
 if (select count(*) from public.gb_support_messages where ticket=item and sender='customer' and created>now()-interval '1 hour')>=20 then return jsonb_build_object('error','Message limit reached.'); end if;
 insert into public.gb_support_messages(ticket,sender,body,event_id) values(item,'customer',details,event);
 update public.gb_support_tickets set status='open',unread=true where id=item;
 return jsonb_build_object('ok',true);
end $$;
revoke all on function public.gb_support_followup(bigint,uuid,bigint,text) from public,anon,authenticated;
grant execute on function public.gb_support_followup(bigint,uuid,bigint,text) to service_role;
notify pgrst,'reload schema';
