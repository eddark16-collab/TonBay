'use strict';
const {Address,db}=require('./ton');
const {walletBalance}=require('./community');
const {HOT_WALLET}=require('./auto-payout-config');
const {processQueued}=require('./auto-payout-worker');
const {reconcile}=require('./auto-payout-reconcile');
const treasury=Address.parse(require('./receiver'));
const hot=Address.parse(HOT_WALLET);
const ADMIN=8176178257;
const sourceRaw=hot.toRawString();

// Not exposed as an API or scheduled job. A reviewed signer implementation
// must provide health() and durable submitOnce(), independently verify claims,
// enforce limits and recheck the DB kill switch before signing.
async function tick(signer){
  if(process.env.GB_AUTO_PAYOUTS_ENABLED!=='true')return {state:'disabled'};
  if(treasury.equals(hot))throw Error('Treasury and hot wallet must differ');
  const [cfg]=await db('gb_auto_payout_config?singleton=eq.true');
  // Reconciliation may continue when DB kill switch is off, but never send.
  const attempts=await db('gb_auto_payout_attempts?verified_hash=is.null&order=claimed_at.asc&limit=2');
  if(attempts.length>1)return {state:'manual_reconciliation'};
  if(attempts.length===1){
    const a=attempts[0];
    if(a.source_raw!==sourceRaw)return {state:'unexpected_source'};
    const result=await reconcile(a);
    return {state:result.confirmed?'confirmed':'awaiting_confirmation'};
  }
  if(cfg?.enabled!==true||cfg.source_raw!==sourceRaw)return {state:'disabled'};
  if(!signer||typeof signer.health!=='function'||typeof signer.submitOnce!=='function')return {state:'signer_missing'};
  const health=await signer.health();
  if(health?.source!==sourceRaw||health?.ready!==true||health?.network!=='mainnet')return {state:'signer_unverified'};
  const signing=await db('tonbay_payouts?status=eq.signing&select=id&limit=1');
  if(signing.length)return {state:'manual_reconciliation'};
  const candidates=await db('tonbay_payouts?status=eq.queued&amount=gte.100000000&amount=lte.10000000000&order=created_at.asc&limit=20');
  for(const p of candidates){
    let destination;
    try{
      const friendly=Address.parseFriendly(p.destination);
      if(friendly.isTestOnly||friendly.isBounceable)continue;
      destination=friendly.address;
    }catch{continue}
    if(destination.workChain!==0||destination.equals(hot)||destination.equals(treasury))continue;
    // Shield and rolling caps are checked atomically by the database claim.
    const observedAt=new Date().toISOString();
    const [treasuryNano,hotNano,reserves]=await Promise.all([
      walletBalance(treasury),walletBalance(hot),db('rpc/tb_reserves','POST',{actor:ADMIN})
    ]);
    if(!/^\d+$/.test(treasuryNano||'')||!/^\d+$/.test(hotNano||'')||!/^\d+$/.test(reserves?.liabilities||''))return {state:'balance_unavailable'};
    if(!Number.isSafeInteger(p.amount)&&!(typeof p.amount==='string'&&/^\d+$/.test(p.amount)))return {state:'invalid_amount'};
    const result=await processQueued({...p,amount:String(p.amount)},{
      enabled:true,sourceVerified:true,signerReady:true,securityClear:true,destinationVerified:true,
      unresolvedSigning:false,sourceRaw,walletNano:(BigInt(treasuryNano)+BigInt(hotNano)).toString(),
      liabilitiesNano:reserves.liabilities,userDailyNano:'0',globalDailyNano:'0'
    },{
      claim:async id=>{
        let a;
        try{
          [a]=await db('rpc/gb_auto_claim','POST',{ref:id,expected_source:sourceRaw,treasury_nano:treasuryNano,hot_nano:hotNano,observed_at:observedAt});
        }catch(e){
          if(e.code==='GB423')return null;
          throw e;
        }
        return a?{...a,id:a.payout_id,status:'signing'}:null;
      },signer
    });
    if(result.reason!=='claim_conflict'&&result.route==='hold')return {state:result.reason};
  }
  return {state:'idle'};
}
module.exports={tick};
