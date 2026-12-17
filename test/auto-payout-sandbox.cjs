'use strict';
// Real TON wallet contracts executed locally. The keypair and balances exist only
// in this test. No Telegram, wallet provider or blockchain RPC is contacted.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {randomUUID,randomBytes}=require('node:crypto');
const {testLedger}=require('../scripts/test-ledger.cjs');
const {Blockchain}=require('@ton/sandbox');
const {Cell,WalletContractV4,internal,SendMode}=require('@ton/ton');
const {keyPairFromSeed,sign}=require('@ton/crypto');
const {createSigner}=require('../lib/auto-payout-signer');
const {processQueued}=require('../lib/auto-payout-worker');
const {findConfirmed}=require('../lib/auto-payout-reconcile');
const {decode,matches}=require('../lib/ton');

test('isolated TON withdrawal, durable single dispatch, decoded delivery, proof and replay',async t=>{
  const chain=await Blockchain.create();
  const boot=await chain.treasury('local boot');
  const recipient=await chain.treasury('local recipient');
  const keys=keyPairFromSeed(randomBytes(32));
  const wallet=WalletContractV4.create({publicKey:keys.publicKey,workchain:0});
  const opened=chain.openContract(wallet);
  await boot.send({to:wallet.address,value:2000000000n,bounce:false,init:wallet.init});
  await opened.sendTransfer({secretKey:keys.secretKey,seqno:0,sendMode:SendMode.PAY_GAS_SEPARATELY,
    messages:[internal({to:boot.address,value:1000000n})]});
  assert.equal(await opened.getSeqno(),1);
  const source=wallet.address.toRawString(),id=randomUUID(),amount='100000000',destination=recipient.address.toString({bounceable:false});
  const {pg,query,p,db}=await testLedger({source,id,amount,destination});
  t.after(()=>pg.close());
  let sends=0,tx,attempt;
  const signer=createSigner({wallet,network:'sandbox',db,enabled:()=>true,
    inspect:async()=>({source,network:'sandbox',active:true,recipientActive:true,seqno:await opened.getSeqno(),
      hotNano:String(await opened.getBalance()),treasuryNano:'0'}),
    sign:async digest=>sign(digest,keys.secretKey),
    broadcast:async bytes=>{
      sends++;
      const msg=Cell.fromBoc(bytes)[0];
      const [seal]=await query('select * from gb_auto_dispatch where payout_id=$1',[id]);
      assert.equal(seal.message_hash,msg.hash().toString('hex'));
      const result=await chain.sendMessage(msg);
      tx=result.transactions.find(x=>x.inMessage?.info.dest?.equals(recipient.address));
      // Deliberately lose the response AFTER execution.
      throw Error('simulated lost response');
    }
  });
  const ctx={enabled:true,sourceRaw:source,sourceVerified:true,signerReady:true,securityClear:true,destinationVerified:true,
    unresolvedSigning:false,walletNano:String(await opened.getBalance()),liabilitiesNano:'1000000000',userDailyNano:'0',globalDailyNano:'0'};
  const claim=async ref=>{
    [attempt]=await query('select * from gb_auto_claim($1,$2,0,$3,clock_timestamp())',[ref,source,ctx.walletNano]);
    return attempt&&{...attempt,status:'signing',id:ref};
  };
  const decision=await processQueued(p,ctx,{claim,signer});
  assert.equal(decision.reason,'unknown_submission_reconcile');
  assert.equal(sends,1);
  assert.equal(await opened.getSeqno(),2);
  assert(tx);
  const request={idempotencyKey:id,source,destination,amount,memo:'TBOUT-'+id};
  await assert.rejects(signer.submitOnce(request));
  assert.equal(sends,1);
  assert.equal((await query('select status from tonbay_payouts where id=$1',[id]))[0].status,'signing');
  const proof=tx.hash().toString('hex');
  const row={account:{address:recipient.address.toRawString()},in_msg:{source:{address:source}},
    raw:tx.raw.toBoc().toString('hex'),hash:proof,block:'sandbox',success:true,aborted:false,utime:tx.now};
  const io={decode,matches,history:async()=>[row]};
  const now=tx.now*1000+31000;
  assert.equal(await findConfirmed(attempt,now-30000,io),null);
  assert.equal(await findConfirmed({...attempt,amount:'100000001'},now,io),null);
  assert.equal(await findConfirmed({...attempt,payout_id:randomUUID()},now,io),null);
  assert.equal(await findConfirmed(attempt,now,io),proof);
  await assert.rejects(findConfirmed(attempt,now,{...io,history:async()=>[row,row]}),/Duplicate/);
  for(let i=0;i<2;i++)assert.equal((await query('select gb_auto_confirm($1,$2) ok',[id,proof]))[0].ok,true);
  assert.equal((await query('select status from tonbay_payouts where id=$1',[id]))[0].status,'paid');
  assert.equal((await query("select count(*) n from tb_alerts where recipient=7 and body like 'Withdrawal paid%'"))[0].n,1);
  assert.equal(String((await query('select tonbay_available(7) n'))[0].n),'900000000');
});
