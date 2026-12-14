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
spending or withdrawals. Before the market migration the displayed total is confirmed top-ups only.
Verification runs when the app opens, after submission, and from Balance.
No background worker is configured. The UI lists the latest ten pending requests.
If the first 1000 transactions after a request do not include the transfer,
or a memo is reused or omitted, reconcile manually before taking further action.
Never resend a pending payment. Test with node test/ton.test.js.

## Telegram collectible trading (disabled by default)

Run db/market.sql after db/ton.sql. It replaces the deposit-only balance
function with the net balance. Do not restore the old deposit-only function.
The gift recipient must be a dedicated Telegram Business user connected to
the bot with gift viewing and transfer rights. Register the authenticated
webhook before testing. TONBAY_GIFT_ACCOUNT_ID is that user's numeric ID,
not a bot username. TONBAY_MARKET_ENABLED=true enables receipt and trading.
Keep disabled until the receiving account, platform rules, custody, support,
withdrawals and test transfers have been verified. Do not move held items
externally. The bot does not spend Stars or transfer gifts out of custody.

Only incoming unique transfers with matching private message sender,
owned gift identifier and known sender in business inventory can be credited.
Hidden senders, upgrades, regular gifts, blockchain NFTs and old transfers
require manual review. A transfer lock prevents listing or buying. Purchases
transfer the internal Storage entitlement only. Trades currently have no fee.
Test with @electric-sql/pglite installed via node db/test-market.cjs.
