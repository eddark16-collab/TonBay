-- Recovery uses the existing invoker RPC and service role, not a definer.
grant update (recovered_at,recovery_head_hash,recovery_seqno,recovery_observed_at) on public.gb_auto_payout_attempts to service_role;
