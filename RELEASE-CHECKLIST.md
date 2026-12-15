# TonBay beta release gates

Do not enable collection offers or launch public trading until these checks pass in an isolated test database.

- [ ] Collection offers: verify canonical collection identity, reservation across purchases and withdrawals, concurrent acceptance, cancellation, expiry, exact nanoTON arithmetic, tier fee and rollback.
- [ ] Price alerts: verify create/remove, ownership, threshold crossing, Telegram delivery and retry.
- [ ] Deposits: verify sender, duplicate webhook, invalid connection, replay and custody.
- [ ] Market: concurrent buy, edit price invalidation, stale offers, insufficient balance.
- [ ] Tier/referrals: self trades, linked-account wash trading, reward accounting.
- [ ] Admin: authorization on every endpoint, audit log, pause trading enforcement server-side.
- [ ] Performance: measure cold/warm Market and Storage on Android; compare before/after.
- [ ] Beta: test wallet connect, deposit, list, edit, bulk sell, buy, quick sell, withdraw and history.
- [ ] Launch: publish custody, fees, manual withdrawals, support, privacy and terms; verify monitoring and rollback.

No test is marked passed without evidence. No production funds should be used for concurrency testing.
