# Backup and recovery — operational checklist

No production backup or restore was performed in this change. The connected Supabase API provides project status and SQL/migrations, not backup inventory or PITR restore to a new project.

1. Owner: open Supabase Database > Backups, confirm plan, timestamp, retention and recovery point objective. Never restore over production as a drill.
2. Use a separate authorized non-production restore target; do not enable copied cron schedules, webhooks, bot credentials or signer keys. Disable automatic payout config and verify network isolation before opening app access.
3. Compare table counts, schema signatures (db/schema-parity-review.sql), RLS/grants, unique constraints, ledger liabilities, gift ownership and payout states. Verify actual TON chain reconciliation separately; a DB backup cannot undo blockchain activity.
4. Test restore with synthetic data first. Verify fresh authentication, balances, gift ownership, idempotency and pause controls; record RPO/RTO and evidence. Never commit actual customer data or secrets to Git.
5. Production incident: stop financial writes using approved admin controls, preserve ledger and dispatch evidence, reconcile all uncertain transfers with chain and custody records before resuming. Restore only following owner-approved recovery plan.

A successful synthetic regression test is not evidence of a production backup.

## Automated synthetic recovery drill
Run `node --test db/test-recovery.cjs`. It uses the existing synthetic TON ledger, disables auto-payouts, exports a local PGlite archive and loads it into a separate in-memory database. It checks balances, pending payout state, uniqueness and anonymous permissions. It does not produce, access or restore a real Supabase backup and does not contact providers. PGlite archive format is not a Supabase restore format.

## Free-plan route (owner confirmed 2026-12-18)
The production dashboard shows Free, no scheduled backups. No paid upgrade made. Use the private-repository kit in scripts/backup/README.md; never send actual backup data or credentials to this public repository. Activation requires a private destination, owner-controlled age key and dedicated read-only database credential. Real production backup/restore remains unverified until the owner setup and isolated restore pass. GitHub main ruleset is now active and requires PR, regression tests and both Vercel checks.

## Alternative when a separate SQL login is unsafe
Production custom login preparation rolled back because managed net extension exposes write privileges through PUBLIC; postgres cannot remove them safely. No login or password created. Use an application-data snapshot (not pg_dump) via a dedicated production-only Vercel POST endpoint, authenticating short-lived GitHub OIDC tokens for the immutable private backup repository, owner, main workflow and audience. Database RPC is stable, service-only, no user arguments and read-only. Backup runner encrypts the HTTPS stream to owner-controlled age recipient before writing it to disk. The snapshot contains public base table rows, table definitions inventory, constraints, indexes, triggers, functions, policies, view definitions, grants and sequence metadata; it is not self-contained executable DDL. No auth/storage/vault/cron schemas or provider credentials included by design. Bound export size: 2.5 MB rows, 3.5 MB total API response; failures produce no artifact. Restore only to compatible isolated schema, preserve integers using PostgreSQL JSONB or arbitrary precision parser, reconcile actual migrations and sequences, disable signer/cron before restoring. Existing full pg_dump kit remains an alternative once a genuinely safe credential exists. Do not treat the data archive as full disaster recovery until real restore verified by owner. Access revocation: disable workflow, remove service-role execute on gb_application_snapshot and remove endpoint. No broad public SQL grants.
