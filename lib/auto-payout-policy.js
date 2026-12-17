'use strict';
// Pure policy only: no signing, network access or database writes.
const TON=1000000000n;
const LIMITS=Object.freeze({min:TON/10n,max:10n*TON,userDaily:10n*TON,globalDaily:50n*TON,feeBuffer:TON/10n});
function nano(value){
  if(typeof value==='bigint'&&value>=0n)return value;
  if(typeof value==='string'&&/^\d+$/.test(value))return BigInt(value);
  throw Error('Invalid nanoTON amount');
}
function assess(p,context={}){
  if(p?.status!=='queued')return {route:'hold',reason:'not_queued'};
  if(context.enabled!==true)return {route:'manual',reason:'disabled'};
  if(context.sourceVerified!==true||context.signerReady!==true)return {route:'hold',reason:'custody_unverified'};
  if(context.securityClear!==true||context.destinationVerified!==true)return {route:'manual',reason:'review_required'};
  if(context.unresolvedSigning!==false)return {route:'hold',reason:'reconciliation_required'};
  try{
    const amount=nano(p.amount), wallet=nano(context.walletNano), liabilities=nano(context.liabilitiesNano);
    if(amount<LIMITS.min||amount>LIMITS.max)return {route:'manual',reason:'amount_limit'};
    if(nano(context.userDailyNano)+amount>LIMITS.userDaily||nano(context.globalDailyNano)+amount>LIMITS.globalDaily)return {route:'manual',reason:'daily_limit'};
    if(wallet<liabilities+LIMITS.feeBuffer||wallet<amount+LIMITS.feeBuffer)return {route:'hold',reason:'insufficient_reserves'};
    return {route:'auto',reason:'eligible'};
  }catch{return {route:'hold',reason:'invalid_or_missing_data'}}
}
module.exports={LIMITS,assess};
