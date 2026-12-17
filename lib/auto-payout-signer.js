'use strict';
const {Address,beginCell,storeMessage,external,internal,SendMode}=require('@ton/core');
const {comment}=require('./ton');
const {LIMITS}=require('./auto-payout-policy');
const {HOT_WALLET}=require('./auto-payout-config');
const {verify,createPublicKey}=require('node:crypto');
const treasury=Address.parse(require('./receiver'));
const hot=Address.parse(HOT_WALLET);
const uuid=/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;

function check(ok){if(!ok)throw Error('Payout verification failed')}

// Internal adapter only. The key provider receives a locally constructed digest,
// never an address, transaction or bytes supplied by a browser.
function createSigner({wallet,network,db,inspect,sign,broadcast,enabled}){
  const source=wallet.address.toRawString();
  if(network==='testnet'){
    check(wallet.walletId?.networkGlobalId===-3&&!wallet.address.equals(hot));
  }else{
    check(network==='sandbox'?!wallet.address.equals(hot):network==='mainnet'&&wallet.address.equals(hot));
  }
  check(!wallet.address.equals(treasury));
  const key=createPublicKey({format:'der',type:'spki',
    key:Buffer.concat([Buffer.from('302a300506032b6570032100','hex'),wallet.publicKey])});
  const health=async()=>({network,source,ready:enabled()===true});
  async function submitOnce({idempotencyKey:id,source:expected,destination,amount,memo}){
    check(enabled()===true&&expected===source&&uuid.test(id)&&memo==='TBOUT-'+id);
    check(typeof amount==='string'&&/^[1-9]\d{0,10}$/.test(amount));
    const value=BigInt(amount);
    check(value>=LIMITS.min && value<=LIMITS.max);
    const {address:to,isTestOnly,isBounceable}=Address.parseFriendly(destination);
    check(isTestOnly===(network==='testnet')&&!isBounceable&&to.workChain===0&&!to.equals(wallet.address)&&!to.equals(treasury));
    const [attempts,queue,cfg,existing]=await Promise.all([
      db('gb_auto_payout_attempts?payout_id=eq.'+id+'&verified_hash=is.null'),
      db('tonbay_payouts?id=eq.'+id+'&status=eq.signing'),
      db('gb_auto_payout_config?singleton=eq.true'),
      db('gb_auto_dispatch?payout_id=eq.'+id+'&select=payout_id')
    ]);
    const a=attempts[0],p=queue[0];
    check(cfg[0]?.enabled===true&&cfg[0].source_raw===source&&existing.length===0);
    check(a?.payout_id===id&&p?.id===id&&p.status==='signing'&&p.tx_hash===null&&a.verified_hash===null&&
      a.source_raw===source&&a.claimed_at&&String(a.claimed_at)===String(p.claimed_at)&&
      String(a.telegram_id)===String(p.telegram_id)&&[a,p].every(row=>row.destination===destination&&String(row.amount)===amount));
    const observed_at=new Date().toISOString();
    const state=await inspect(wallet.address,to);
    check(state?.source===source && state.network===network && state.active===true && state.recipientActive===true);
    const {seqno,treasuryNano,hotNano}=state;
    // Initial transfers have no effective expiry in standard V4 and V5. Bootstrap separately.
    check(Number.isInteger(seqno)&&seqno>0&&seqno<0xffffffff);
    for(const n of [treasuryNano,hotNano])check(typeof n==='string'&&/^\d+$/.test(n));
    check(BigInt(hotNano)>=value+LIMITS.feeBuffer);
    const expires=Math.floor(Date.now()/1000)+60;
    check(enabled()===true);
    const body=await wallet.createTransfer({
      seqno,timeout:expires,sendMode:SendMode.PAY_GAS_SEPARATELY|SendMode.IGNORE_ERRORS,
      messages:[internal({to,value,bounce:true,body:comment(memo)})],
      signer:async cell=>{
        const digest=cell.hash();
        const signature=await sign(Buffer.from(digest));
        check(Buffer.isBuffer(signature)&&signature.length===64&&verify(null,digest,key,signature));
        return signature;
      }
    });
    const message=beginCell().store(storeMessage(external({to:wallet.address,body}))).endCell();
    check(enabled()===true);
    // Only a definite true authorizes a single network call. A timeout is ambiguous.
    const sealed=await db('rpc/gb_auto_seal','POST',{ref:id,expected_source:source,dest:destination,nano:amount,
      wallet_seqno:seqno,message_id:message.hash().toString('hex'),expires,treasury_nano:treasuryNano,hot_nano:hotNano,observed_at});
    check(sealed===true&&enabled()===true&&Date.now()<1000*(expires-5));
    await broadcast(message.toBoc(),{expires,claimedAt:a.claimed_at});
  }
  return {health,submitOnce};
}

module.exports={createSigner};
