# GemBay TON withdrawals

Automatic withdrawals start paused. The existing deposit and manual payout wallet stays in lib/receiver.js. Only the dedicated Turnkey V4R2 account in lib/auto-payout-config.js can send automatic withdrawals. A transfer from the treasury is never part of setup.

## Limits

- Each automatic withdrawal pays exactly 100,000,000 nanoTON (0.1 TON). This is the existing minimum and the approved maximum.
- Across all users the total is 0.1 TON per rolling 24 hours. The clock starts at verified delivery. Unconfirmed attempts block other submissions. The database serializes manual and automatic claims, cancellations and dispatches.
- Requests made before enabling, during a hold, over the cap or older than ten minutes stay manual. Pausing and re-enabling resets the cutoff. Users can cancel while queued.
- The dedicated wallet needs 0.2 TON available before a payout. This includes a 0.1 TON buffer for network fees. Combined reserves must also cover outstanding liabilities plus that buffer. The global payout cap measures the amount delivered. Actual network fees are additional.

## Operating procedure

1. Apply the automatic withdrawals migration, deploy the production server, then install the production-only schedule. The scheduler issues single-use 55-second tickets. Check for a paused heartbeat every 15 minutes or one check per minute when enabled or awaiting confirmation.
2. Revoke the beta signing credential in Turnkey before funding this account. Give the production service a separate key with only the required account read and signing access. Keep its TURNKEY_API_PUBLIC_KEY and TURNKEY_API_PRIVATE_KEY in Vercel as Sensitive, Production only. Never enter a seed phrase or wallet private key. Redeploy after changing variables.
3. The production environment requires the pinned organization, database and project, TONAPI_KEY and GB_AUTO_PAYOUTS_ENABLED=true. The database switch remains off independently. Select Admin → TON withdrawals → Automatic withdrawals → Check signer & wallet. This verifies a fresh off-chain signature even when the wallet is empty.
4. Verify account ownership, policies, reserves and the derived address before separately funding and initializing the dedicated V4R2 account. The worker never initializes a wallet or sweeps treasury funds. First expected sequence is 1. A zero sequence, unexpected key, code, plugins, stale state or unexpected sequence stops the worker.
5. After a successful check, enable in Admin. Only the verified Telegram administrator can change the switch. The server repeats the checks. For emergency pause use Pause, or update public.gb_auto_payout_config set enabled=false where singleton. The environment flag can also be set to false with a redeploy. Leave the schema flag defined to preserve reconciliation.

## Investigation

Check the latest scheduler result, queue, immutable attempt, dispatch and recipient transaction. A sealed message alone does not prove delivery. Require the expected source, destination, amount, TBOUT memo, successful decoded transaction and at least 30 seconds of confirmation. If a submission is uncertain, leave it locked for manual investigation. Never resend, unlock or refund based on a timeout. A pause cannot recall an already submitted transfer.

See [testnet receipts and offline checks](AUTO-PAYOUT-PHASE2.md).
