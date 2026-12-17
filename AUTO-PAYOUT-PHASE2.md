# GemBay automatic withdrawals · beta status

Production continues to use manual withdrawals. The automatic worker has no public route, mainnet broadcast adapter or schedule. The beta app runs in the tonbay-beta Vercel project. Its production environment points at TonBay-Staging. Keep both switches off.

## What passed

- The original Turnkey request reached the ED25519 account but returned HTTP 400 when signing. The corrected V2 request uses hexadecimal input and `HASH_FUNCTION_NOT_APPLICABLE`. The beta server verified the resulting signature and derived the pinned V4R2 address from the returned key. The signed input was a fresh domain-separated challenge.
- The public TON testnet run used two V5R1 wallets (global ID -3, subwallets 0 and 1) derived from the same verified key. Turnkey signed the activation and the payout. Both signatures were also verified against the outgoing transactions. No mainnet transaction was sent.
- Staging has the shield guard, disabled claim and confirmation schema, and one-use dispatch record. The rollback test passed using service_role, including shield enforcement, duplicate dispatch rejection and idempotent confirmation. No synthetic payouts remain. Anonymous and authenticated callers cannot invoke the payout RPCs.
- A local PostgreSQL 17 cluster passed concurrent claims, manual processing, cancellation races, single dispatch and daily cap checks. The TON sandbox executed a V4R2 transfer using a temporary key, then simulated losing the network response. The immutable dispatch record blocked resubmission. The decoded recipient transaction authorized one paid event. No Telegram message was sent.
- The admin queue identifies automatic attempts. When the dedicated source is configured, reserve checks include both distinct wallets. Missing balance data fails closed. Existing deployments without the automatic schema continue using the original manual path.

## Public testnet receipt

Beta commit `97ade90` executed the one-off run. The first signed transaction activated the two wallets and sent 0.025 test TON. A separate 0.1 test TON withdrawal ran through the reservation, claim, signing, dispatch and confirmation code with a private, in-memory PostgreSQL ledger. The verified recipient transaction produced one paid event. Customer balances and production jobs were untouched.

- [Sender transaction](https://testnet.tonviewer.com/transaction/2c843c7c0379671cb635151b3c777d57153fcc7095dcbf2a8ad97728df0dc57a)
- [Recipient transaction](https://testnet.tonviewer.com/transaction/284291e8d5af00db5818159ecc53d89270fe0ea8dee1a26a918e5e2b1c2fdd52)
- Memo `TBOUT-77c611d6-6b3e-4619-9db4-fafce3dc2a3a`
- The sender balance decreased by 0.127059743 test TON. Both wallets retained 1.997836520 of the original 2 test TON combined. Total network charges were 0.002163480 test TON.

The staging evidence table holds two outgoing message hashes and one recipient transaction hash. Its unique step key prevented resends. The staging service role no longer has write access. The live test CLI is retired. Do not replay this withdrawal.

## Repeat the checks

1. Run `npm ci` and `npm test` for the local regression suite. It cannot perform a real signature or transfer.
2. For actual lock contention, start an empty PostgreSQL cluster with TCP disabled and a private Unix socket under /tmp. Run `GB_TEST_PG_SOCKET=/tmp/path-to-private-socket node db/auto-payout-races.cjs`. The test creates roles and a fresh scratch database in that disposable cluster.
3. On clean staging only, `db/check-auto-payout.sql` uses a single transaction and rolls back all its changes. It depends on both `db/auto-payout-draft.sql` and `db/auto-payout-seal.sql`. Check that enabled is false, source_raw is null, and the attempt and dispatch tables are empty afterwards.
4. For a real signature, run `npm run check:beta-signer` as a one-off build command in the isolated beta environment with its existing secrets. Confirm the explicit ED25519 PASS line, wallet version and test balance in build logs. A normal deployment does not run this command. The check accepts no external payload and writes no credentials or site files.

## Remaining release gates

This was an isolated public testnet withdrawal. The target mainnet wallet is V4R2, and production currently has no automatic sender. Never reuse the testnet addresses, balances or evidence for production verification.

Before a production rollout, review the signer policy, treasury control, liabilities, available fee buffer and source activity. The live adapter must bind the approved account, inspect fresh wallet state and seqno, validate the recipient and submit only after the exact dispatch authorization. A new V4 wallet needs separate initialization, since its first transfer has no effective expiry. The automation also needs a protected scheduler and monitoring. Keep public signing and broadcast disabled until the end-to-end test and owner review are complete.

The dispatch log stores the external message hash and sequence number, never the signed message. A sealed record does not establish delivery. If a submission is ambiguous, reconcile against the recorded source, amount, destination and TBOUT memo. Never send the same payout manually or automatically a second time.
