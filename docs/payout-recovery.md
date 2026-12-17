# Withdrawal incident recovery

Keep automatic withdrawals paused. The monitor distinguishes `unsealed_manual_review` (no recorded dispatch seal after 120 seconds) from `awaiting_confirmation`. Neither status authorizes a transfer, a second attempt, a cancellation or a balance adjustment. A read-only 429 retry never retries signing or broadcasting.

Before recovery, independently verify current finalized history of the dedicated wallet and recipient from the claim time, using reliable mainnet sources; check exact amount, source, destination, memo and sequence. Record the evidence and reconcile any transaction through the existing verification flow. If a seal exists, never assume a timeout means nonpayment. If independent evidence is unavailable or incomplete, keep the request held.

The current code has no supported cancellation/release operation for an already claimed automatic attempt. Implement and test a separate owner-authorized, audited recovery workflow before resolving such a request, including atomic revalidation of pause, immutable payout, attempt, dispatch and proof state. Do not remove an attempt, change the user's balance directly or weaken existing payout checks. Do not re-enable automatic withdrawals until the incident is reconciled, the full suite is green, reserves and signer are verified and the operator explicitly confirms enablement.

This change only improves read-only rate-limit handling and diagnosis. It does not resolve the open incident or send funds.
