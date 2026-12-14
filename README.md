# TonBay
TONBAY Telegram NFT Gift Marketplace

## Native TON deposits

Run db/ton.sql in the project's Supabase SQL Editor. Set TELEGRAM_BOT_TOKEN,
SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY and TONAPI_KEY on Vercel only.
The public recipient must match in SQL and api/deposit.js. Use an active
TON mainnet wallet. Set TONBAY_DEPOSITS_ENABLED=false to stop new payments.
GET /api/deposit reports ledger availability and readiness. Never send
directly to the recipient. A unique comment from Balance is required.

This is a separate top-up ledger. It does not migrate old records or implement
spending or withdrawals. The displayed total is confirmed top-ups only.
Verification runs when the app opens, after submission, and from Balance.
No background worker is configured. The UI lists the latest ten pending requests.
If the first 1000 transactions after a request do not include the transfer,
or a memo is reused or omitted, reconcile manually before taking further action.
Never resend a pending payment. Test with node test/ton.test.js.
