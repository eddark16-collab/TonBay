# GemBay feature review

This is an unpublished change set based on `3e7d9fb`. The separate HTML preview uses fixtures, blocks network access and resets on reload. Its launcher combines customer and operator controls for review. In the app, the server checks the signed Telegram identity and the configured operator for each privileged action.

## Review paths

- Profile → Security. The voluntary 24-hour lock requires Telegram session data issued within the last five minutes. It blocks new trades, sales, transfers and withdrawal requests, including moving a queued payout to signing. Cancellation and unlisting remain available. The lock has no early unlock. Requests approved before activation and transfers already being signed may still complete. Review and cancel any unrecognized queued requests. Listings that remain open become visible again after expiry.
- Profile → My tickets. Create a ticket, follow up and read the thread. Attach a screenshot through @GemBaySbot. Both entry points share a five-ticket limit in a rolling 24 hours. An operator can search, set priority, respond, close and reopen from the Support Inbox. A reply saved to the inbox is available even when the optional Telegram notification fails. Only the first message and the last answer are recoverable from the v1 records.
- Profile → Smart Trading or open any listed or stored gift. The Heroic Helmet example uses a fixed 2% fee. Real estimates use the current membership rate. 234 TON to 269 TON yields 29.62 TON net and 12.66% ROI at 2%. The same trade yields 29.889 TON at 1.9%. Amounts are computed as integer nanoTON. A goal price uses the smallest valid price that reaches the goal after fees. No trade is placed.
- Collection analytics uses completed GemBay sales and current listings. The trend shows active UTC dates. A period is compared to the preceding interval of the same length. The gift history is the last 25 sales across all dates.
- Profile → Profit & loss. Fees are actual fees paid. Cost and profit exclude trades where an acquisition cannot be matched. Swaps and prizes reset the cost. External costs can be modeled in the calculator but do not change the ledger.
- Rewards uses existing Club points. One level spans 100 XP. Daily check-in earns 10 XP, the safety quiz 5, a listing favorite 5 and a gift price alert 10. Each pays once per UTC day. Prior Club points carry over. Only the last historical check-in and quiz dates exist to seed mission history. The leaderboard ranks UTC calendar periods by completed volume or mission XP. It shows pseudonyms and the viewer's own rank.
- Admin → Channel posts. The existing scheduled worker checks posting rights and listing validity. New listings and sales use the public gift artwork, available model and rarity data, a price and a button to the listing or sales history. Telegram rejecting an image with HTTP 400 triggers a text fallback. An ambiguous timeout does not cause a second send. Check failed deliveries manually. The offline post examples send nothing.
- Motion follows the device's reduced-motion setting. Haptics require a compatible Telegram client.

## Database and rollout notes

The two SQL migrations target the existing GemBay schema including the original `db/support-v1.sql`, current trading, exchange, insights, price watch, marketplace, beta, trust and bot tables. Do not apply them blindly to a separate test project with a partially implemented support schema. Compare its schema first. The integration fixture in `db/test-studio.cjs` lists all prerequisites.

For a later approved release, validate the production baseline on an isolated copy. Apply each migration transactionally in timestamp order, protection and support first, trading and rewards second. The acquisition backfill briefly locks gift and trade writes. Coordinate the server and client release with the migration to avoid v1 support writes after backfill. Keep real channel dispatch and payment integrations disabled while testing an isolated copy.

No new environment keys are required. The existing support bot token, distinct webhook secret and numeric support administrator ID are needed for bot delivery. The app uses its existing service-role connection. Keep all tokens and service keys on the server. A real Telegram photo delivery, real wallet transfer and verification against a deployed database remain outside this offline review.

## Local verification

Run `node --test --test-concurrency=2 test/*.js test/*.cjs db/test-*.cjs` after installing dependencies. The database tests run on disposable PGlite instances. The API tests use mock Telegram calls. Mobile checks include 320, 390, 430 and 768 px widths, the nested gift inspector, both support roles, security, the calculator, XP and leaderboard navigation.
