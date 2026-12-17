'use strict';
const {LIMITS}=require('./auto-payout-policy');
// Diagnostic only. This never authorizes, signs or submits a transaction.
function activationReadiness(account, now=Math.floor(Date.now()/1000)){
  if(!account||!Number.isSafeInteger(account.sync_utime)||account.sync_utime<now-60||account.sync_utime>now+10||
     typeof account.balance!=='string'||!/^\d+$/.test(account.balance))
    return {state:'unavailable'};
  const balance=BigInt(account.balance), minimum=LIMITS.max+LIMITS.feeBuffer;
  const funded=balance>=minimum;
  if(account.state==='frozen')return {state:'frozen',balance:account.balance,funded};
  if(account.state==='uninitialized'||account.state==='uninit'||account.state==='nonexist')
    return {state:funded?'uninitialized_funded':'uninitialized_low_balance',balance:account.balance,funded};
  if(account.state==='active')
    return {state:funded?'active_requires_validation':'active_low_balance',balance:account.balance,funded};
  return {state:'unavailable'};
}
module.exports={activationReadiness};
