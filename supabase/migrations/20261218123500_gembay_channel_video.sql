set local lock_timeout='4s';
alter table public.gb_queue drop constraint gb_queue_kind_check,
 add constraint gb_queue_kind_check check(kind in ('broadcast','listing','sale','day','giveaway')
 or (kind='video' and ref='launch-velvet-01' and recipient=0));
-- Permanent receipt survives outbox cleanup. Never automatically resend on timeout.
create table public.gb_video_posts(
 campaign text primary key check(campaign='launch-velvet-01'),
 job_id uuid unique not null,
 started timestamptz not null default now(),
 message_id bigint check(message_id>0)
);
alter table public.gb_video_posts enable row level security;
revoke all on public.gb_video_posts from public,anon,authenticated,service_role;
grant select,insert(campaign,job_id),update(message_id) on public.gb_video_posts to service_role;
notify pgrst,'reload schema';
