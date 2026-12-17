-- TonBay-Staging only. One row per step, separate from all user ledgers.
-- A persisted outgoing hash is a no-retry marker, not a payment receipt.
create table public.gb_testnet_evidence (
  step text primary key check(step in ('activate','withdraw','receipt')),
  ref uuid not null check(ref='77c611d6-6b3e-4619-9db4-fafce3dc2a3a'::uuid),
  source text not null check(source='0QDh0k6TBLK61KSAyAJU7TvdsGabAh963ksA6yVTbQ02MgEh'),
  recipient text not null check(recipient ~ '^0Q[A-Za-z0-9_-]{46}$' and recipient<>source),
  amount bigint not null check(amount=case step when 'activate' then 25000000 else 100000000 end),
  hash text unique not null check(hash ~ '^[0-9a-f]{64}$'),
  recorded_at timestamptz not null default clock_timestamp()
);
alter table public.gb_testnet_evidence enable row level security;
revoke all on public.gb_testnet_evidence from public,anon,authenticated,service_role;
grant select,insert(step,ref,source,recipient,amount,hash) on public.gb_testnet_evidence to service_role;
notify pgrst,'reload schema';
