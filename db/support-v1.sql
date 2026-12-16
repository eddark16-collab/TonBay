-- Isolated support tables; no financial tables are modified.
create table public.gb_support_tickets (
 id uuid primary key default gen_random_uuid(), uid bigint not null check(uid>0),
 category text not null check(category in ('ton','gift','trade','security','bug')),
 body text not null check(length(body)<=3000),
 photo text check(length(photo)<=512),
 event_id bigint not null unique, created timestamptz not null default now(),
 status text not null default 'open' check(status in ('open','answered','closed')),
 answer text check(length(answer)<=3000), answered_at timestamptz,
 check(length(body)>0 or photo is not null)
);
create index gb_support_owner on public.gb_support_tickets(uid,created desc);
create index gb_support_open on public.gb_support_tickets(created) where status='open';
alter table public.gb_support_tickets enable row level security;
revoke all on public.gb_support_tickets from public,anon,authenticated,service_role;
grant select,insert,update(status,answer,answered_at) on public.gb_support_tickets to service_role;
create table public.gb_support_drafts (
 uid bigint primary key check(uid>0), category text not null check(category in ('ton','gift','trade','security','bug')),
 expires timestamptz not null default now()+interval '15 minutes'
);
alter table public.gb_support_drafts enable row level security;
revoke all on public.gb_support_drafts from public,anon,authenticated,service_role;
grant select,insert,update,delete on public.gb_support_drafts to service_role;
create function public.gb_support_create(person bigint, event bigint, details text, attachment text default null)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare d public.gb_support_drafts%rowtype; t public.gb_support_tickets%rowtype;
begin
 if person is null or person<=0 then raise exception 'Invalid user'; end if;
 perform pg_advisory_xact_lock(person);
 select * into t from public.gb_support_tickets where event_id=event and uid=person;
 if found then return jsonb_build_object('id',t.id,'duplicate',true); end if;
 select * into d from public.gb_support_drafts where uid=person and expires>now() for update;
 if not found then return jsonb_build_object('error','Choose a category first.'); end if;
 if (select count(*) from public.gb_support_tickets where uid=person and created>now()-interval '1 day')>=5 then
 return jsonb_build_object('error','Daily ticket limit reached.'); end if;
 insert into public.gb_support_tickets(uid,category,body,photo,event_id) values(person,d.category,details,attachment,event) returning * into t;
 delete from public.gb_support_drafts where uid=person;
 return jsonb_build_object('id',t.id,'duplicate',false);
end $$;
revoke all on function public.gb_support_create(bigint,bigint,text,text) from public,anon,authenticated;
grant execute on function public.gb_support_create(bigint,bigint,text,text) to service_role;
notify pgrst,'reload schema';
