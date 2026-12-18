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
