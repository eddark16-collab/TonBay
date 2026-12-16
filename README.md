# GemBay
GEMBAY Telegram NFT Gift Marketplace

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

## Telegram collectibles with manual delivery

Install db/ton.sql, db/market.sql and db/delivery.sql in that order.
The business account and delivery operator are pinned to @Gembaybot (8176178257).
Set TONBAY_MARKET_ENABLED=false to pause. A conflicting TONBAY_GIFT_ACCOUNT_ID disables trading.
The bot reads inventory and checks incoming unique transfers with visible senders.
No automatic gift transfer or Stars spending is used. Review missing receipts manually.
Do not redeposit a delivered collectible. Its slug remains reserved to prevent replay.
In Storage, approve only after checking availability and the recipient's numeric ID.
After approval, send once from Telegram, verify the actual recipient in Telegram,
then confirm manual delivery. Inventory absence alone cannot prove who received it.
Never move listed gifts. Escalate interrupted deliveries for manual reconciliation.
Sales credit the seller the gross price less 2% rounded down to whole nanoton in fees.
The fee stays in the receiving wallet. Track it with select sum(fee) from public.tonbay_trades.
Reapply db/market.sql and db/delivery.sql after any db/ton.sql installation.

## Manual TON withdrawals
Use the Supabase SQL Editor as the project owner. Review queued requests with
select id,destination,amount,created_at from public.tonbay_payouts where status='queued' order by created_at;
Amounts are in nanoton. Check the destination, liquidity and fees. Claim one request with
select public.tonbay_claim('REQUEST_UUID');
Only a returned link authorizes a new payment. NULL means stop. Sign once from
the configured receiving wallet using the exact transfer link, including TBOUT comment.
Pay network fees separately. Never resend after an uncertain result.
The recipient can select Check payout in Transaction history after 30 seconds.
If a payment fails or falls outside the last 100 destination transactions, reconcile
the original transaction and memo on chain before manually updating its status.
Never release a reservation while a signed transfer could still execute.
Queued withdrawals can be cancelled by the requester.
Test with @electric-sql/pglite installed via node db/test-market.cjs.

## Profile admin panel
Install db/admin.sql after db/delivery.sql. Only the authenticated @Gembaybot
account (8176178257) may access dashboard data and review queued TON payouts.
The admin must connect the configured receiving wallet and sign once.
Both the SQL claim and the app lock the same queued row. Use one method only.
Verify on TON after 30 seconds. Reconcile any interrupted signing manually before
releasing funds. Dashboard users include accounts with a top-up request or gift
activity. Fees are gross seller commissions, before any operating expenses.
Test with node test/admin.cjs and node db/test-market.cjs.

## Exchange
Install db/exchange.sql once, last, after admin and delivery. It extends the balance,
history and admin functions. Do not rerun older setup scripts on a live database.
Keep the Telegram main Mini App configured for ?startapp=ref_UUID links.
The first signed launch sets the invitation. Preexisting users are ineligible.
One inviter per sale earns 10% of the actual fee rounded down in nanoton.
Buyer referral takes priority, then seller. Neither participant can earn on that sale.
A self-referral check cannot detect all coordinated activity across multiple accounts.

Offers hold available funds for 24 hours. Unlisting or selling closes competing offers.
Reconciliation includes active offers and unpaid withdrawals in liabilities.
Wallet balances include unrelated transfers and exclude network costs already spent.
Investigate any shortfall before approving withdrawals. The log starts with this update.

Users opt into direct Telegram messages from Profile. The bot needs write access.
Authenticated visits and actions drain the database outbox, up to five events per batch.
There is no always-on worker. Retries stop after four attempts or one day.
Telegram sends may repeat after an ambiguous network failure. Never settle using a message.
Rankings use UTC calendar periods, pseudonymous tags and completed TON trades.
Media previews use Telegram sticker thumbnails and optional TGS in an isolated player.
Run node test/community.cjs, node test/manual-gifts.cjs, node test/admin.cjs and node db/test-market.cjs.

## GemBay 2.0 insights
Apply db/insights.sql after db/exchange.sql. Rankings here use rolling 24-hour
completed sales volume. The portfolio values stored gifts at current GemBay
collection floors, including own offers. Unpriced holdings are excluded.
Resale profit deducts purchase cost and seller fees only when a prior purchase
exists on GemBay. Charts show up to 50 latest sales. Shared sale_UUID links
target a specific listing in the Telegram main Mini App and expire on relisting.

## Closed beta

Existing installations with tier fees, manual delivery and gift price watches use the Marketplace and Beta migrations under supabase/migrations. Apply the alert schedule only after the matching /api/gifts worker is serving production. The schedule needs pg_cron and pg_net. Each invocation uses a short-lived ticket. Do not run the legacy setup scripts over a live database. db/current-trading.sql is a test fixture for the deployed tier rules.

Run the isolated checks with `node --test --test-concurrency=1 test/*.js test/*.cjs db/test-*.cjs`. They never need a funded wallet. A passing local run does not verify a real Telegram transfer or on-chain payout.

- The verified custodian admits up to 20 applicants. A beta link opens Club without granting access. Set TONBAY_BULK_BUY_ENABLED to false to disable beta checkout. Bulk bids and collection offers retain their independent switches.
- Admin trading pause is enforced by the database on new listings, sales, bids, auctions and swaps. Unlisting, eligible cancellations and withdrawals remain available. For an incident, pause first, reconcile committed gifts and balances, then restore the previous known good Vercel deployment if needed. Keep the additive tables and audit records.
- Check the tonbay-market-alerts job, HTTP responses and expired tickets separately. Stop this job before rolling the API back to a version without the worker. Re-enable after a verified release.
- Before wider rollout, verify the real Telegram client, monitor alerts and manual delivery, review terms for your jurisdiction and follow RELEASE-CHECKLIST.md. Counts alone do not prove organic sales.

## Trust and launch controls

Public sales reports are served at `/api/gifts?report=sales&page=0` with 15 results per page. Only price, time and collectible slug leave the server for each sale. Inbox notifications and seller decisions use signed Telegram sessions. Seller badges identify an account reviewed by the custodian. Buyers see a pseudonym and completed sale count. A gift returning to a previous seller within 24 hours no longer creates a referral reward.

Admin → Sellers & launch displays the latest scheduled wallet check. It compares the configured TON account with liabilities including reserved withdrawals. The expected balance can exceed liabilities due to fees or other wallet funds. A shortfall or failed check triggers a private notice on status change. The Telegram copy follows the existing opt-in. The separate reserve schedule uses pg_cron and pg_net after deploying the matching worker. Stop the tonbay-reserve-check job before rolling back the worker.

The approved channel invitation has a fixed destination, text and one-use authorization. If delivery is uncertain, check the actual channel. Never reset a pending or completed send to retry automatically. The TimelessBook giveaway requires the authenticated Storage owner to start it after reviewing the terms. A reservation prevents competing trades or withdrawals. After closing, the custodian draws once, verifies live Telegram transferability and confirms delivery in Storage to the recorded winner. No external gift transfer or wallet signature is automated.

## GemBay bot

The private Telegram menu uses the bot username from getMe. The existing business webhook also handles private messages, callbacks and channel permissions. Admin controls remain restricted to the numeric custodian account. /withdrawals and /giveaway open the authenticated Mini App for decisions.

- /start opens the banner and buttons. /notifications separates account alerts from GemBay news. /stop turns both off.
- The administrator can use /stats, /users, /withdrawals, /giveaway, /channel and /broadcast. A broadcast requires a preview and a confirmation within 15 minutes. It targets only news subscribers who opted in before the draft. A later unsubscribe cancels queued messages.
- /channel checks publishing rights for @tonbaynews and provides a pause switch. Public announcements contain listing or completed sale details, active giveaways, and a daily summary at 00:05 UTC for days with trades. A missing channel permission prevents publishing. The first grant can be detected by my_chat_member or checked again with /channel.
- Apply the bot schema before deploying the matching webhook, then configure Telegram via the protected registration endpoint. Confirm that the webhook still includes both business update types. Activate the separate bot jobs migration only with the matching worker in production. Service tickets have one fixed purpose and expire after 75 seconds.
- Inspect gb_queue for failed or interrupted deliveries before manually intervening. An uncertain dispatch is never automatically resent. Stop the gembay-bot-outbox and gembay-bot-daily jobs before rolling the worker back.
