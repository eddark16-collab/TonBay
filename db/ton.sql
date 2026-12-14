begin;
-- Dedicated TON top-ups. Never count legacy pending requests as payments.
create table if not exists public.tonbay_topups (
  id uuid primary key default gen_random_uuid(),
  telegram_id bigint not null,
  recipient text not null,
  memo text not null unique,
  amount_nano bigint not null check(amount_nano between 100000000 and 10000000000000),
  after_lt text not null,
  created_at timestamptz not null default now(),
  tx_hash text unique check(tx_hash ~ '^[0-9a-f]{64}$'),
  confirmed_at timestamptz,
  check ((tx_hash is null) = (confirmed_at is null))
);
create index if not exists topup_user on public.tonbay_topups(telegram_id,created_at desc);
alter table public.tonbay_topups enable row level security;
revoke all on public.tonbay_topups from public,anon,authenticated,service_role;
grant select,insert on public.tonbay_topups to service_role;
grant update(tx_hash,confirmed_at) on public.tonbay_topups to service_role;

-- The confirmed rows are the ledger. No separate counter to double increment.
create or replace function public.tonbay_topup_state(uid bigint)
returns jsonb language sql stable security invoker set search_path = '' as $$
 select jsonb_build_object(
 'receiver','UQA_4SHKe8pIALeQZU7K8LF5LdlU2c8Wc8Q0wYpZfA4vxGhc',
 'nano',coalesce(sum(amount_nano) filter(where tx_hash is not null),0)::text,
 'pending',coalesce((select jsonb_agg(p) from (
    select id,amount_nano,created_at from public.tonbay_topups
    where telegram_id=uid and tx_hash is null order by created_at desc limit 10
 ) p),'[]'::jsonb))
 from public.tonbay_topups where telegram_id=uid
$$;
revoke all on function public.tonbay_topup_state(bigint) from public,anon,authenticated;
grant execute on function public.tonbay_topup_state(bigint) to service_role;
notify pgrst,'reload schema';
commit;
