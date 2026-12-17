'use strict';
const {readTon}=require('./ton-read-retry');
const {Cell}=require('@ton/core');
const {setTimeout:sleep}=require('node:timers/promises');
const {Address,db}=require('./ton');
const {walletBalance}=require('./community');
const {HOT_WALLET,productionReady}=require('./auto-payout-config');
const {LIMITS}=require('./auto-payout-policy');
const hot=Address.parse(HOT_WALLET);
const treasury=Address.parse(require('./receiver'));
const source=hot.toRawString();
const endpoint='https://toncenter.com/api/v2/';

function requireState(ok){if(!ok)throw Error('Wallet safety check failed')}

function validateWallet(wallet,account,expected,now=Date.now()/1000){
  requireState(account?.state==='active'&&Number.isSafeInteger(account.sync_utime)&&
    account.sync_utime>=now-60&&account.sync_utime<=now+10);
  requireState(typeof account.balance==='string'&&/^\d+$/.test(account.balance)&&
    BigInt(account.balance)>=LIMITS.max+LIMITS.feeBuffer);
  const code=Cell.fromBase64(account.code);
  const data=Cell.fromBase64(account.data).beginParse();
  const seqno=data.loadUint(32);
  // Match V4R2 code, wallet ID, key and empty plugin dictionary.
  requireState(code.equals(wallet.init.code)&&data.asCell().equals(wallet.init.data.beginParse().skip(32).asCell()));
  requireState(seqno===expected&&seqno>0&&seqno<0xffffffff);
  return {seqno,hotNano:account.balance};
}
async function recipientWallet(to){
  requireState(to.workChain===0&&!to.equals(hot)&&!to.equals(treasury));
  const r=await readTon('https://tonapi.io/v2/accounts/'+encodeURIComponent(to.toRawString()),{
    headers:{Authorization:'Bearer '+process.env.TONAPI_KEY},redirect:'error',signal:AbortSignal.timeout(5000)});
  const account=await r.json();
  requireState(r.ok&&account.address===to.toRawString()&&account.status==='active'&&account.is_wallet===true);
  return true;
}

async function inspect(wallet,to){
  requireState(productionReady()&&wallet.address.equals(hot)&&!treasury.equals(hot));
  const observed_at=new Date().toISOString();
  const [r,treasuryNano,rows,recipientActive]=await Promise.all([
    readTon(endpoint+'getAddressInformation?address='+HOT_WALLET,{redirect:'error',signal:AbortSignal.timeout(6000)}),
    walletBalance(treasury),
    db('gb_auto_dispatch?source_raw=eq.'+source+'&select=seqno&order=seqno.desc&limit=1'),
    to?recipientWallet(to):false
  ]);
  const account=await r.json();
  requireState(r.ok&&account.ok===true&&typeof treasuryNano==='string'&&/^\d+$/.test(treasuryNano));
  let checked;
  try{checked=validateWallet(wallet,account.result,rows.length?Number(rows[0].seqno)+1:1)}
  catch(error){
    if(!to&&!rows.length)error.diagnosis=require('./auto-payout-activation').describe(wallet,account.result);
    throw error;
  }
  const last=account.result.last_transaction_id;
  const h=last?.hash;
  const headHash=typeof h==='string'&&/^[0-9a-fA-F]{64}$/.test(h)?h.toLowerCase():
    typeof h==='string'&&/^[A-Za-z0-9+/]{43}=$/.test(h)?Buffer.from(h,'base64').toString('hex'):null;
  return {...checked,observed_at,treasuryNano,network:'mainnet',source,active:true,recipientActive,
    headHash,headLt:typeof last?.lt==='string'?last.lt:null};
}

// One attempt even if the provider times out. A response is never proof of payment.
async function broadcast(boc,{expires,claimedAt}){
  await sleep(1200);
  const [cfg]=await db('gb_auto_payout_config?singleton=eq.true');
  requireState(productionReady()&&cfg?.enabled===true&&cfg.source_raw===source&&
    Date.parse(cfg.enabled_at)<=Date.parse(claimedAt)&&Date.now()<(expires-5)*1000);
  const r=await fetch(endpoint+'sendBoc',{method:'POST',redirect:'error',signal:AbortSignal.timeout(8000),
    headers:{'Content-Type':'application/json'},body:JSON.stringify({boc:boc.toString('base64')})});
  requireState(r.ok&&(await r.json()).ok===true);
}

module.exports={inspect,broadcast,validateWallet};
