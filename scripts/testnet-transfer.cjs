'use strict';
// One authorized TON testnet drill. Pinned wallets, payout and value. No user
// input, general signing endpoint, scheduler, mainnet RPC or customer ledger.
const {WalletContractV5R1,Cell,beginCell,internal,external,storeMessage,loadMessage,SendMode}=require('@ton/ton');
const {setTimeout:sleep}=require('node:timers/promises');
const {comment,db:staging,decode,matches}=require('../lib/ton');
const {processQueued}=require('../lib/auto-payout-worker');
const {createSigner}=require('../lib/auto-payout-signer');
const {findConfirmed}=require('../lib/auto-payout-reconcile');
const {testLedger}=require('./test-ledger.cjs');

const sourceAddress='0QDh0k6TBLK61KSAyAJU7TvdsGabAh963ksA6yVTbQ02MgEh';
const id='77c611d6-6b3e-4619-9db4-fafce3dc2a3a';
const funded=2000000000n, maxSpend=200000000n, bootAmount=25000000n, payout=100000000n;
const asTest=address=>address.toString({testOnly:true,bounceable:false});
const ensure=(ok,msg)=>{if(!ok)throw Error(msg)};
const log=(...args)=>console.log('GemBay testnet',...args);
const hash=cell=>cell.hash().toString('hex');
const b64=cell=>cell.toBoc().toString('base64');
const now=()=>Math.floor(Date.now()/1000);
function pair(pk){
  const create=subwalletNumber=>WalletContractV5R1.create({workchain:0,publicKey:pk,walletId:{
    networkGlobalId:-3,context:{workchain:0,walletVersion:'v5r1',subwalletNumber}
  }});
  const source=create(0),recipient=create(1);
  ensure(!source.address.equals(recipient.address),'wallet collision');
  return {source,recipient};
}

// Standard first-transfer helpers hardcode an unbounded expiration. Rebuild
// the signature tail with a short validity window even on seqno zero.
async function activation(source,recipient,sign){
  const timeout=now()+75;
  const unsigned=await source.createTransfer({seqno:0,signer:async()=>Buffer.alloc(64),
    sendMode:SendMode.PAY_GAS_SEPARATELY|SendMode.IGNORE_ERRORS,
    messages:[internal({to:recipient.address,bounce:false,init:recipient.init,value:bootAmount,
      body:comment('GemBay testnet activation')})]});
  const s=unsigned.beginParse();
  const header=s.loadBits(64);
  ensure(s.loadUint(32)===0xffffffff&&s.preloadUint(32)===0,'unexpected V5 initial layout');
  const builder=beginCell().storeBits(header).storeUint(timeout,32).storeBits(s.loadBits(s.remainingBits-512));
  while(s.remainingRefs)builder.storeRef(s.loadRef());
  const signing=builder.endCell();
  const signature=await sign(signing.hash());
  const body=beginCell().storeSlice(signing.beginParse()).storeBuffer(signature).endCell();
  return beginCell().store(storeMessage(external({to:source.address,init:source.init,body}))).endCell();
}

let last=0;
async function rpc(method,args){
  // TON Center public tier. Only reads can be retried.
  for(let i=0;i<3;i++){
    await sleep(Math.max(0,1150-(Date.now()-last)));
    last=Date.now();
    const base='https://testnet.toncenter.com/api/v2/'+method;
    const get=method==='getAddressInformation'||method==='getTransactions';
    const res=await fetch(get?base+'?'+new URLSearchParams(args):base,{
      method:get?'GET':'POST',redirect:'error',signal:AbortSignal.timeout(12000),
      ...(get?{}:{headers:{'Content-Type':'application/json'},body:JSON.stringify(args)})
    });
    if(res.status===429&&get&&i<2){await sleep(2300);continue}
    const data=await res.json().catch(()=>null);
    ensure(data?.ok===true&&res.ok,method+' HTTP '+res.status);
    return data.result;
  }
}
async function state(wallet){
  const r=await rpc('getAddressInformation',{address:asTest(wallet.address)});
  ensure(/^\d+$/.test(r.balance)&&Math.abs(r.sync_utime-now())<90,'unavailable or stale state');
  const balance=BigInt(r.balance);
  if(r.state==='uninitialized')return {balance,active:false,seqno:0};
  ensure(r.state==='active'&&Cell.fromBase64(r.code).equals(wallet.init.code),'unexpected wallet code');
  const data=Cell.fromBase64(r.data).beginParse(),initial=wallet.init.data.beginParse();
  ensure(data.loadBit(),'signature auth disabled');
  const seqno=data.loadUint(32);
  initial.skip(33);
  ensure(data.asCell().equals(initial.asCell()),'unexpected key, network or extensions');
  return {balance,active:true,seqno,lt:r.last_transaction_id.lt,lastHash:Buffer.from(r.last_transaction_id.hash,'base64').toString('hex'),
    block:r.block_id};
}

async function estimate(message){
  const m=loadMessage(message.beginParse());
  const result=await rpc('estimateFee',{address:sourceAddress,body:b64(m.body),ignore_chksig:false,
    init_data:m.init?b64(m.init.data):'',init_code:m.init?b64(m.init.code):''});
  let total=0n;
  for(const f of [result.source_fees,...(result.destination_fees||[])]){
    for(const k of ['in_fwd_fee','storage_fee','gas_fee','fwd_fee']){
      ensure(Number.isSafeInteger(f[k])&&f[k]>=0,'invalid estimated fee');
      total+=BigInt(f[k]);
    }
  }
  ensure(total>0n&&total<25000000n,'fee outside budget');
  return total;
}

async function run({pk,sign,mode}){
  const {source,recipient}=pair(pk);
  const dest=asTest(recipient.address);
  const sourceRaw=source.address.toRawString();
  ensure(asTest(source.address)===sourceAddress,'wrong test source');
  ensure(['inspect','execute'].includes(mode),'invalid mode');
  const disabled=async()=>{
    const [c]=await staging('gb_auto_payout_config?singleton=eq.true');
    ensure(process.env.GB_AUTO_PAYOUTS_ENABLED==='false'&&c?.enabled===false&&c.source_raw===null,'automation must be off');
  };
  await disabled();
  const records=await staging('gb_testnet_evidence?select=*');
  ensure(records.every(r=>r.ref===id&&r.source===sourceAddress&&r.recipient===dest),'unexpected prior run');
  const recorded=step=>records.find(r=>r.step===step);
  const s=await state(source),r=await state(recipient);
  log('recipient',dest);
  log('balances',String(s.balance),String(r.balance),'seqnos',s.seqno,r.seqno);
  if(mode==='inspect')return;
  if(recorded('receipt')){log('already confirmed, no send');return}
  const append=async(step,amount,digest)=>{
    await disabled();
    const [saved]=await staging('gb_testnet_evidence','POST',{step,ref:id,source:sourceAddress,recipient:dest,amount:String(amount),hash:digest});
    ensure(saved?.hash===digest&&saved.step===step,'missing evidence');
    records.push(saved);
    return saved;
  };
  async function send(step,message,amount,priorBalance){
    const fee=await estimate(message);
    log(step,'fee estimate',String(fee));
    ensure(funded-priorBalance+amount+fee+10000000n<=maxSpend,'spending cap');
    const m=loadMessage(message.beginParse());
    const slice=m.body.beginParse();slice.skip(64);
    const expiry=slice.loadUint(32);
    ensure(m.info.dest.equals(source.address)&&expiry>now()+15&&expiry<=now()+80,'invalid outgoing envelope');
    // Staging has a UNIQUE step key and no delete/update grants. Persist only
    // the identity of the signed message. Never retry any send, even on timeout.
    await append(step,amount,hash(message));
    log(step,'sealed');
    await rpc('sendBoc',{boc:b64(message)});
    log(step,'submitted');
  }

  if(!recorded('activate')){
    ensure(!s.active&&!r.active&&s.balance===funded&&r.balance===0n,'initial funding mismatch');
    const message=await activation(source,recipient,sign);
    await send('activate',message,bootAmount,s.balance);
  }
  async function waitFor(n){
    for(let i=0;i<12;i++){
      const a=await state(source);
      if(a.seqno===n){
        const b=await state(recipient);
        if(a.active&&b.active&&b.seqno===0&&b.balance>0n)return {a,b};
      }
      ensure(a.seqno<=n,'unexpected sender activity');
      await sleep(2000);
    }
    throw Error('waiting for chain, do not resend');
  }
  if(recorded('withdraw')){log('withdrawal already sealed, reconcile only');return}
  const {a,b}=await waitFor(1);
  ensure(a.balance>=funded-55000000n&&a.balance<=funded-bootAmount&&b.balance<=bootAmount,'unexpected deployment cost');
  log('both active',String(a.balance),String(b.balance));
  const ledger=await testLedger({source:sourceRaw,id,amount:String(payout),destination:dest});
  const {pg,query,p,db}=ledger;
  try{
    let attempt,failure;
    const signer=createSigner({wallet:source,network:'testnet',db,enabled:()=>!recorded('withdraw'),
      inspect:async()=>{
        const sender=await state(source),receiver=await state(recipient);
        ensure(sender.lastHash===a.lastHash&&receiver.lastHash===b.lastHash&&sender.balance===a.balance,'state changed');
        return {network:'testnet',source:sourceRaw,active:sender.active,recipientActive:receiver.active,seqno:sender.seqno,
          treasuryNano:'0',hotNano:String(sender.balance)};
      },
      sign,
      broadcast:async bytes=>{
        const message=Cell.fromBoc(bytes)[0];
        const [seal]=await query('select message_hash from gb_auto_dispatch where payout_id=$1',[id]);
        ensure(seal?.message_hash===hash(message),'unsealed withdrawal');
        await send('withdraw',message,payout,a.balance);
      }
    });
    const ctx={enabled:true,sourceRaw,sourceVerified:true,signerReady:true,securityClear:true,destinationVerified:true,
      unresolvedSigning:false,walletNano:String(a.balance),liabilitiesNano:'1000000000',userDailyNano:'0',globalDailyNano:'0'};
    const result=await processQueued(p,ctx,{
      claim:async ref=>{
        [attempt]=await query('select * from gb_auto_claim($1,$2,0,$3,clock_timestamp())',[ref,sourceRaw,ctx.walletNano]);
        return attempt&&{...attempt,status:'signing',id:ref};
      },
      signer:{submitOnce:async req=>{try{await signer.submitOnce(req)}catch(e){failure=e;throw e}}}
    });
    if(failure)throw failure;
    ensure(result.reason==='await_chain_verification','worker refused payment');
    const delivered=await waitFor(2);
    ensure(delivered.b.lastHash!==b.lastHash&&delivered.b.balance>b.balance,'receipt pending');
    const spent=funded-delivered.a.balance;
    ensure(spent>0n&&spent<=maxSpend,'unexpected network cost');
    log('source debit',String(spent));
    const proof=await verifyReceipt(recipient,attempt,delivered.b);
    ensure((await query('select gb_auto_confirm($1,$2) ok',[id,proof]))[0].ok,'confirmation refused');
    ensure((await query("select status,tx_hash from tonbay_payouts where id=$1",[id]))[0].status==='paid','missing paid status');
    ensure((await query("select count(*) n from tb_alerts where recipient=7 and body like 'Withdrawal paid%'"))[0].n===1,'notification mismatch');
    await append('receipt',payout,proof);
    log('PASS one paid event, no real ledger change',proof);
  }finally{await pg.close()}
}

async function verifyReceipt(recipient,attempt,snapshot){
  const rows=await rpc('getTransactions',{address:asTest(recipient.address),limit:'10',archival:'true'});
  const list=rows.map(item=>{
    const raw=Buffer.from(item.data,'base64').toString('hex');
    const hash=Buffer.from(item.transaction_id.hash,'base64').toString('hex');
    const tx=decode({hash,raw});
    return {account:{address:recipient.address.toRawString()},in_msg:{source:{address:tx.inMessage?.info.src?.toRawString()}},
      raw,hash,utime:item.utime,block:snapshot.block,success:tx.description.type==='generic'&&!tx.description.aborted,aborted:tx.description.aborted};
  });
  const receipt=list.find(row=>row.hash===snapshot.lastHash);
  ensure(receipt,'unexpected receipt');
  await sleep(Math.max(0,(receipt.utime+32)*1000-Date.now()));
  const confirmed=await state(recipient);
  ensure(confirmed.lastHash===receipt.hash,'receiver state changed');
  const proof=await findConfirmed(attempt,Date.now(),{history:async()=>list,decode,matches});
  ensure(proof===receipt.hash,'receipt not verified');
  return proof;
}

module.exports={run,pair,activation,verifyReceipt};
