'use strict';
const {beginCell,external,storeMessage,Cell,fromNano}=require('@ton/core');
const {setTimeout:sleep}=require('node:timers/promises');
const {HOT_WALLET,productionReady}=require('./auto-payout-config');
const {Address,db}=require('./ton');
const {LIMITS}=require('./auto-payout-policy');
const hot=Address.parse(HOT_WALLET);
const source=hot.toRawString();
const endpoint='https://toncenter.com/api/v2/';
const minimum=LIMITS.max+LIMITS.feeBuffer;
const activationBuffer=10000000n;

function check(ok){if(!ok)throw Error('Activation unavailable')}

// V4's default first transfer uses an unlimited expiry. Instead sign a
// short-lived op 0 with no message references. No TON can be forwarded.
async function buildActivation(wallet,sign){
  const expires=Math.floor(Date.now()/1000)+60;
  const payload=beginCell().storeUint(wallet.walletId,32).storeUint(expires,32)
    .storeUint(0,32).storeUint(0,8).endCell();
  const sig=await sign(payload.hash());
  check(Buffer.isBuffer(sig)&&sig.length===64);
  const body=beginCell().storeBuffer(sig).storeSlice(payload.beginParse()).endCell();
  const message=beginCell().store(storeMessage(external({to:wallet.address,init:wallet.init,body}))).endCell();
  return {message,expires};
}

function describe(wallet,account,now=Date.now()/1000){
  check(Number.isSafeInteger(account?.sync_utime)&&account.sync_utime>=now-60&&account.sync_utime<=now+10);
  check(typeof account.balance==='string'&&/^\d+$/.test(account.balance));
  const balance=BigInt(account.balance);
  const inactive=account.state==='uninitialized'&&!account.code&&!account.data;
  const initial=account.state==='active'&&Cell.fromBase64(account.code).equals(wallet.init.code)&&
    Cell.fromBase64(account.data).equals(wallet.init.data);
  const amount=fromNano(balance)+' TON';
  if(inactive||initial){
    const enough=balance>=minimum+activationBuffer;
    return {activationReady:enough,result:'Signature verified. V4R2 needs activation. Balance '+amount+
      (enough?'. Select Activate wallet. Only network fees apply.':
       '. Activation requires 0.21 TON including a fee buffer. Revoke beta signing access before funding.')};
  }
  if(account.state==='active'&&balance<minimum)
    return {result:'Signature verified. Wallet balance '+amount+'. At least 0.2 TON is required for withdrawals.'};
  return {result:'Signature verified. Check wallet state, sequence and reserve coverage. Keep withdrawals paused.'};
}

async function diagnosis(wallet){
  check(productionReady()&&wallet.address.equals(hot));
  const r=await fetch(endpoint+'getAddressInformation?address='+HOT_WALLET,{redirect:'error',signal:AbortSignal.timeout(6000)});
  const data=await r.json();
  check(r.ok&&data.ok===true);
  return describe(wallet,data.result);
}

async function activate(wallet,sign){
  check(productionReady()&&wallet.address.equals(hot)&&!hot.equals(Address.parse(require('./receiver'))));
  const [[cfg],previous,attempts]=await Promise.all([
    db('gb_auto_payout_config?singleton=eq.true'),db('gb_auto_bootstrap?select=source_raw&limit=1'),
    db('gb_auto_payout_attempts?select=payout_id&limit=1')
  ]);
  if(cfg?.enabled!==false||cfg.source_raw!==null||attempts.length||previous.length)
    return {error:'Activation blocked or already submitted. Check the wallet. Do not retry.'};
  const current=await diagnosis(wallet);
  if(!current.activationReady)return {error:current.result};
  const {message,expires}=await buildActivation(wallet,sign);
  // A unique receipt is required before the only send attempt.
  const message_hash=message.hash().toString('hex');
  const [saved]=await db('gb_auto_bootstrap','POST',{source_raw:source,message_hash,valid_until:new Date(expires*1000).toISOString()});
  check(saved?.message_hash===message_hash&&saved.source_raw===source);
  await sleep(1200);
  const [last]=await db('gb_auto_payout_config?singleton=eq.true');
  check(productionReady()&&last?.enabled===false&&last.source_raw===null&&Date.now()<(expires-5)*1000);
  const r=await fetch(endpoint+'sendBoc',{method:'POST',redirect:'error',signal:AbortSignal.timeout(8000),
    headers:{'Content-Type':'application/json'},body:JSON.stringify({boc:message.toBoc().toString('base64')})});
  check(r.ok&&(await r.json()).ok===true);
  return {result:'Activation submitted. Wait a minute, then check the wallet again. Withdrawals remain paused.'};
}

module.exports={buildActivation,describe,diagnosis,activate};
