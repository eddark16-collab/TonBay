-- At most one activation broadcast for the fixed V4R2 source. No signed bytes.
create table public.gb_auto_bootstrap (
 source_raw text primary key check(source_raw='0:d00d9cf42b9af66a49c0e4e40dc3fbca5b48d4e32ec04808c74f96e173dd7e50'),
 message_hash text unique not null check(message_hash ~ '^[0-9a-f]{64}$'),
 recorded_at timestamptz not null default clock_timestamp(),
 valid_until timestamptz not null check(valid_until>recorded_at and valid_until<=recorded_at+interval '90 seconds')
);
alter table public.gb_auto_bootstrap enable row level security;
revoke all on public.gb_auto_bootstrap from public,anon,authenticated,service_role;
grant select,insert(source_raw,message_hash,valid_until) on public.gb_auto_bootstrap to service_role;
notify pgrst,'reload schema';
