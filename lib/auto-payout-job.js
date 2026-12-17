'use strict';
const {setTimeout:sleep}=require('node:timers/promises');
const {Address,db}=require('./ton');
const {HOT_WALLET,hasAutoSchema,production,productionReady}=require('./auto-payout-config');
const {processQueued}=require('./auto-payout-worker');
const {reconcile}=require('./auto-payout-reconcile');
const {productionSigner,productionInspector,signerDiagnostic}=require('./turnkey-payout');
const {LIMITS}=require('./auto-payout-policy');
const treasury=Address.parse(require('./receiver'));
const hot=Address.parse(HOT_WALLET);
const ADMIN=8176178257;
const sourceRaw=hot.toRawString();
const configPath='gb_auto_payout_config?singleton=eq.true';
const monitorPath='gb_auto_monitor?singleton=eq.true';
const unresolved='gb_auto_payout_attempts?verified_hash=is.null&recovered_at=is.null&order=claimed_at.asc&limit=2';
const signing='tonbay_payouts?status=eq.signing&select=id&limit=1';

async function preflight(signer,destination){
  const [state,reserves]=await Promise.all([signer.preflight(destination),db('rpc/tb_reserves','POST',{actor:ADMIN})]);
  if(state.source!==sourceRaw||state.network!=='mainnet'||state.active!==true||
    (destination&&state.recipientActive!==true)||!/^\d+$/.test(reserves?.liabilities||''))throw Error('Verification failed');
  const total=BigInt(state.treasuryNano)+BigInt(state.hotNano);
  if(total<BigInt(reserves.liabilities)+LIMITS.feeBuffer||BigInt(state.hotNano)<LIMITS.max+LIMITS.feeBuffer)
    throw Error('Insufficient reserves');
  return {...state,walletNano:String(total),liabilitiesNano:reserves.liabilities};
}

async function tick(){
  if(!hasAutoSchema()||!production()||treasury.equals(hot))return 'disabled';
  // Read-only chain reconciliation remains available after a pause.
  const attempts=await db(unresolved);
  if(attempts.length>1)return 'manual_reconciliation';
  if(attempts.length===1){
    const a=attempts[0];
    if(a.source_raw!==sourceRaw)return 'unexpected_source';
    const result=await reconcile(a);
    if(result.confirmed)return 'confirmed';
    // Diagnostic only: a missing dispatch seal never authorizes a retry,
    // cancellation, balance change or a manual payment.
    const claimed=Date.parse(a.claimed_at);
    if(Number.isFinite(claimed)&&Date.now()-claimed>120000){
      const seals=await db('gb_auto_dispatch?payout_id=eq.'+a.payout_id+'&select=payout_id');
      if(!Array.isArray(seals))throw Error('Invalid dispatch response');
      if(seals.length===0)return 'unsealed_manual_review';
    }
    return 'awaiting_confirmation';
  }
  const [cfg]=await db(configPath);
  if(cfg?.enabled!==true)return 'paused';
  if(!productionReady()||cfg.source_raw!==sourceRaw||!cfg.enabled_at)return 'configuration_blocked';
  if((await db(signing)).length)return 'manual_reconciliation';
  // The view excludes every request made in a rolling hold, including those
  // made while an earlier attempt was unconfirmed. Claim repeats this check.
  const [p]=await db('gb_auto_candidates?order=created_at.asc,id.asc&limit=1');
  if(!p)return 'idle';
  let destination;
  try{
    const friendly=Address.parseFriendly(p.destination);
    destination=friendly.address;
    if(friendly.isTestOnly||friendly.isBounceable||destination.workChain!==0||
      destination.equals(hot)||destination.equals(treasury)||String(p.amount)!==String(LIMITS.max))
      return 'manual_review';
  }catch{return 'manual_review'}
  const signer=await productionSigner();
  const state=await preflight(signer,destination);
  // Leave room for a second fresh TON Center read before signing.
  await sleep(1200);
  const result=await processQueued({...p,status:'queued',amount:String(p.amount)},{
    enabled:true,sourceVerified:true,signerReady:true,securityClear:true,destinationVerified:true,
    unresolvedSigning:false,sourceRaw,walletNano:state.walletNano,liabilitiesNano:state.liabilitiesNano,
    userDailyNano:'0',globalDailyNano:'0'
  },{
    claim:async id=>{
      let a;
      try{
        [a]=await db('rpc/gb_auto_claim','POST',{ref:id,expected_source:sourceRaw,
          treasury_nano:state.treasuryNano,hot_nano:state.hotNano,observed_at:state.observed_at});
      }catch(e){
        if(e.code==='GB423')return null;
        throw e;
      }
      return a?{...a,id:a.payout_id,status:'signing'}:null;
    },signer
  });
  return result.reason;
}

async function run(req,res){
  const ticket=req.body?.ticket;
  const denied=()=>res.status(401).json({error:'Unauthorized'});
  if(req.method!=='POST'||!hasAutoSchema()||!production()||typeof ticket!=='string'||
    !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(ticket))return denied();
  try{
    if(await db('rpc/gb_take_auto_ticket','POST',{ticket})!==true)return denied();
    const state=await tick().catch(()=>'check_failed');
    await db(monitorPath,'PATCH',{state,checked:new Date().toISOString()});
    const ok=state!=='check_failed';
    return res.status(ok?200:503).json({ok});
  }catch{return res.status(503).json({ok:false})}
}

async function status(){
  const [[cfg],[monitor]]=await Promise.all([db(configPath),db(monitorPath)]);
  return {enabled:cfg.enabled,ready:productionReady(),wallet:HOT_WALLET,checked:monitor?.checked,state:monitor?.state};
}

async function control(action){
  if(!hasAutoSchema()||!production())return {error:'Production only.'};
  if(action==='pause'){
    const [row]=await db(configPath,'PATCH',{enabled:false});
    if(row?.enabled!==false)return {error:'Check the withdrawal status.'};
    return {result:'Paused. Open transfers still require verification.'};
  }
  if(!['inspect','check','enable','activate'].includes(action))return {error:'Invalid operation.'};
  if(!productionReady())return {error:'Production keys or settings are missing.'};
  if(action==='inspect'){
    try{
      const inspector=await productionInspector();
      await preflight(inspector);
      return {result:'Wallet identity, sequence and reserves verified. No signature requested. Signing readiness is not tested.'};
    }catch(e){
      const diagnostic=signerDiagnostic(e);
      console.warn('GemBay wallet inspection failed: '+diagnostic);
      return {error:'Read-only wallet check failed. Keep withdrawals paused. No signature requested.'};
    }
  }
  let signer;
  try{signer=await productionSigner();}
  catch(e){
    const diagnostic=signerDiagnostic(e);
    console.warn('GemBay signer check failed: '+diagnostic);
    return {error:'Turnkey verification failed ('+diagnostic+'). Do not fund the wallet.'};
  }
  if(action==='activate')return signer.activate().catch(()=>({error:'Activation unconfirmed. Check wallet status before taking any further action.'}));
  try{await preflight(signer)}
  catch(e){
    if(action==='check'&&e.diagnosis)return e.diagnosis;
    return {error:'Signature verified. Check the wallet, sequence and reserves before enabling.'};
  }
  if(action==='check')return {result:'Signature, wallet and reserves verified. No transfer sent.'};
  const [[monitor],open,pending]=await Promise.all([db(monitorPath),db(unresolved),db(signing)]);
  if(open.length||pending.length||!['paused','confirmed','idle'].includes(monitor?.state)||
    !(Math.abs(Date.now()-Date.parse(monitor?.checked))<18*60000))
    return {error:'Check the scheduler and reconcile open transfers first.'};
  const [row]=await db(configPath+'&enabled=eq.false','PATCH',{enabled:true,source_raw:sourceRaw});
  if(row?.enabled!==true||!row.enabled_at)return {error:'Refresh the withdrawal status.'};
  return {result:'Enabled for new eligible requests only.'};
}
module.exports={run,status,control};
