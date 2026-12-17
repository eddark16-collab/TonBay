'use strict';
const {Address,history,decode,matches,db}=require('./ton');
// Only server-selected immutable attempt records, never user-supplied proof.
async function findConfirmed(attempt,now=Date.now(),io={history,decode,matches}){
  const source=Address.parseRaw(attempt.source_raw);
  const recipient=Address.parse(attempt.destination);
  if(source.equals(recipient)||source.workChain!==0||recipient.workChain!==0)throw Error('Invalid payout wallets');
  if(!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(attempt.payout_id)||!/^\d+$/.test(String(attempt.amount)))throw Error('Invalid payout identity');
  const claimed=Date.parse(attempt.claimed_at);
  if(!Number.isFinite(claimed))throw Error('Invalid claim timestamp');
  const rows=await io.history(recipient,'limit=100&sort_order=desc');
  const found=[];
  for(const row of rows){
    if(!row.success||row.aborted||!row.block||!Number.isFinite(row.utime)||row.utime*1000<claimed-5000||row.utime*1000>now-30000||
      row.account?.address!==recipient.toRawString()||row.in_msg?.source?.address!==source.toRawString()||!/^[0-9a-f]{64}$/.test(row.hash))continue;
    const tx=io.decode(row);
    if(tx.now===row.utime&&tx.address===BigInt('0x'+recipient.hash.toString('hex'))&&
      tx.inMessage?.info.src?.equals(source)&&io.matches(tx,{
      recipient:recipient.toRawString(),amount_nano:attempt.amount,after_lt:'0',memo:'TBOUT-'+attempt.payout_id
    }))found.push(row.hash);
  }
  // Multiple matching transfers are an incident, not a successful retry.
  if(found.length>1)throw Error('Duplicate transfer: manual reconciliation required');
  return found[0]||null;
}
async function reconcile(attempt){
  const expected=Address.parse(require('./auto-payout-config').HOT_WALLET).toRawString();
  if(attempt.source_raw!==expected)throw Error('Unexpected payout source');
  const hash=await findConfirmed(attempt);
  if(!hash)return {confirmed:false};
  const [seal]=await db('gb_auto_dispatch?payout_id=eq.'+attempt.payout_id+'&select=source_raw');
  if(seal?.source_raw!==expected)throw Error('Unrecorded payout submission');
  const confirmed=await db('rpc/gb_auto_confirm','POST',{ref:attempt.payout_id,proof:hash});
  return {confirmed:confirmed===true,hash};
}
module.exports={findConfirmed,reconcile};
