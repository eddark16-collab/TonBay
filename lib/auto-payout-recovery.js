'use strict';
const {Address,db,history,decode}=require('./ton');
const {HOT_WALLET,hasAutoSchema,production,productionReady}=require('./auto-payout-config');
const {findConfirmed}=require('./auto-payout-reconcile');
const {productionSigner}=require('./turnkey-payout');
const source=Address.parse(HOT_WALLET);
const uuid=/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
function check(ok){if(!ok)throw Error('Recovery evidence incomplete. Keep withdrawals paused.');}
// Two provider reads must agree on the exact latest transaction; require
// a contiguous source history back to before the claim, with no outgoing
// messages or external wallet commands after the claim.
function verifySourceHistory(rows,state,claimed,rawSource,decodeTx=decode){
 check(Array.isArray(rows)&&rows.length>0&&rows.length<=100&&Number.isFinite(claimed)&&
   /^[0-9a-f]{64}$/.test(state.headHash||'')&&/^\d+$/.test(state.headLt||''));
 let expectedHash=state.headHash,expectedLt=BigInt(state.headLt);
 const account=BigInt('0x'+Address.parseRaw(rawSource).hash.toString('hex'));
 for(const row of rows){
   check(row.hash===expectedHash&&row.account?.address===rawSource);
   const tx=decodeTx(row);
   check(tx.address===account&&tx.lt===expectedLt&&Number.isInteger(tx.now));
   if(tx.now*1000<claimed-5000)return state.headHash;
   check(tx.inMessage?.info?.type==='internal'&&tx.outMessages?.size===0);
   expectedHash=tx.prevTransactionHash.toString(16).padStart(64,'0');
   expectedLt=tx.prevTransactionLt;
 }
 throw Error('Source history does not cover the claim');
}
async function recoverUnsealed(id){
 check(uuid.test(id)&&hasAutoSchema()&&production()&&productionReady());
 const [[cfg],[a],[p],seals]=await Promise.all([
   db('gb_auto_payout_config?singleton=eq.true'),
   db('gb_auto_payout_attempts?payout_id=eq.'+id),
   db('tonbay_payouts?id=eq.'+id),
   db('gb_auto_dispatch?payout_id=eq.'+id+'&select=payout_id')
 ]);
 const raw=source.toRawString(),claimed=Date.parse(a?.claimed_at);
 check(cfg?.enabled===false&&cfg.source_raw===raw&&a?.source_raw===raw&&
   a.recovered_at===null&&a.verified_hash===null&&a.confirmed_at===null&&
   p?.status==='signing'&&p.tx_hash===null&&p.claimed_at===a.claimed_at&&
   p.destination===a.destination&&String(p.amount)===String(a.amount)&&
   String(p.telegram_id)===String(a.telegram_id)&&seals.length===0&&
   Number.isFinite(claimed)&&Date.now()-claimed>120000);
 // Existing signer check signs an off-chain health digest only; no transfer.
 const signer=await productionSigner();
 const state=await signer.preflight();
 check(state.source===raw&&state.active===true&&state.network==='mainnet'&&
   Number.isInteger(state.seqno)&&state.seqno>0);
 const [rows,confirmed]=await Promise.all([
   history(source,'limit=100&sort_order=desc'),findConfirmed(a)
 ]);
 check(confirmed===null);
 const head=verifySourceHistory(rows,state,claimed,raw);
 check(Date.now()-Date.parse(state.observed_at)<25000);
 const result=await db('rpc/gb_auto_recover_unsealed','POST',{
   ref:id,expected_source:raw,head_hash:head,wallet_seqno:state.seqno,observed_at:state.observed_at
 });
 check(result===true);
 return {result:'Unsent withdrawal cancelled. Reservation released. Automatic withdrawals remain paused.'};
}
module.exports={verifySourceHistory,recoverUnsealed};
