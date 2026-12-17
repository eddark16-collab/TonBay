'use strict';
const {assess}=require('./auto-payout-policy');
// Adapter contract: claim() must atomically lock the queued row and recheck
// policy, including aggregate limits and global single-flight, in the DB.
// Signer must independently enforce policy, source, immutable amount and memo,
// and persist idempotency by payout UUID before any network broadcast.
// This module is intentionally not wired into any public endpoint or cron.
async function processQueued(p,context,adapters){
  const decision=assess(p,context);
  if(decision.route!=='auto')return decision;
  const locked=await adapters.claim(p.id);
  if(!locked)return {route:'hold',reason:'claim_conflict'};
  if(locked.id!==p.id||locked.status!=='signing'||String(locked.amount)!==String(p.amount)||locked.destination!==p.destination||
    String(locked.telegram_id)!==String(p.telegram_id)||
    (context.sourceRaw!==undefined&&locked.source_raw!==context.sourceRaw))
    return {route:'hold',reason:'claim_mismatch_reconcile'};
  try{
    await adapters.signer.submitOnce({
      idempotencyKey:locked.id,
      source:locked.source_raw,
      destination:locked.destination,
      amount:String(locked.amount),
      memo:'TBOUT-'+locked.id
    });
    return {route:'hold',reason:'await_chain_verification'};
  }catch{
    // A timeout is not proof that no transaction was sent. Never unlock or retry.
    return {route:'hold',reason:'unknown_submission_reconcile'};
  }
}
module.exports={processQueued};
