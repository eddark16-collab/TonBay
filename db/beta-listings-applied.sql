-- Applied ONLY to beta on 2026-12-18; do not replay on production.
-- Empty legacy compatibility table, matching production columns/indexes, stricter grants.
create table public.tonbay_listings (
 id uuid primary key default gen_random_uuid(), nft_address text not null,
 seller_telegram_id bigint not null, seller_wallet_address text not null,
 price_nano bigint not null check(price_nano>0), status text not null default 'pending',
 created_at timestamptz default now(), buyer_telegram_id bigint, buyer_wallet_address text,
 sale_price_nano bigint, commission_nano bigint, seller_payout_nano bigint,
 commission_rate_bps integer default 500, payment_reference text, sold_at timestamptz
);
create unique index tonbay_one_open_listing_per_nft on public.tonbay_listings(nft_address) where status in ('pending','active');
alter table public.tonbay_listings enable row level security;
revoke all on public.tonbay_listings from public,anon,authenticated,service_role;
grant select,insert,update on public.tonbay_listings to service_role;
notify pgrst,'reload schema';
