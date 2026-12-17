'use strict';
// Real TON wallet contracts executed locally. The keypair and balances exist only
// in this test. No Telegram, wallet provider or blockchain RPC is contacted.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {randomUUID,randomBytes}=require('node:crypto');
const {PGlite}=require('@electric-sql/pglite');
const {Blockchain}=require('@ton/sandbox');
const {Cell,WalletContractV4,internal,SendMode}=require('@ton/ton');
const {keyPairFromSeed,sign}=require('@ton/crypto');
const {createSigner}=require('../lib/auto-payout-signer');
const {processQueued}=require('../lib/auto-payout-worker');
const {findConfirmed}=require('../lib/auto-payout-reconcile');
const {decode,matches}=require('../lib/ton');

test('isolated TON withdrawal, durable single dispatch, decoded delivery, proof and replay',async t=>{
  const pg=new PGlite();
  t.after(()=>pg.close());
  const execFile=path=>pg.exec(fs.readFileSync(path,'utf8'));
  await pg.exec('create role anon; create role authenticated; create role service_role bypassrls; create table tonbay_users(telegram_id bigint,username text); grant select on tonbay_users to service_role;');
  for(const f of ['ton','market','delivery','exchange'])await execFile('db/'+f+'.sql');
  const guards=fs.readFileSync('supabase/migrations/20261216222841_gembay_protection_support.sql','utf8');
  await pg.exec(guards.slice(0,guards.indexOf('create index gb_shield_expiry'))+
    guards.slice(guards.indexOf('create function public.gb_assert_open'),guards.indexOf('create function public.gb_enforce_shield')));
  for(const f of ['auto-payout-draft','auto-payout-seal','check-auto-payout'])await execFile('db/'+f+'.sql');
  const query=async(sql,args=[])=>(await pg.query(sql,args)).rows;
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
  await query('update gb_auto_payout_config set enabled=true,source_raw=$1',[source]);
  await pg.exec("insert into tb_members(uid,alerts) values(7,true);set role service_role");
  await query("insert into tonbay_topups(telegram_id,recipient,memo,amount_nano,after_lt,confirmed_at,tx_hash) values(7,'sim','sim',1000000000,'1',now(),repeat('e',64))");
  assert.equal((await query('select tonbay_reserve(7,$1,$2,$3) r',[id,destination,amount]))[0].r,'queued');
  const p={id,amount,destination,status:'queued',telegram_id:7};
  const db=async(path,method,params)=>{
    if(path==='rpc/gb_auto_seal'){
      assert.equal(method,'POST');
      const {ref,expected_source,dest,nano,wallet_seqno,message_id,expires,treasury_nano,hot_nano,observed_at}=params;
      return (await query('select gb_auto_seal($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) r',
        [ref,expected_source,dest,nano,wallet_seqno,message_id,expires,treasury_nano,hot_nano,observed_at]))[0].r;
    }
    if(path==='gb_auto_payout_config?singleton=eq.true')return query('select * from gb_auto_payout_config');
    if(path==='gb_auto_payout_attempts?payout_id=eq.'+id+'&verified_hash=is.null')
      return query('select * from gb_auto_payout_attempts where payout_id=$1 and verified_hash is null',[id]);
    if(path==='tonbay_payouts?id=eq.'+id+'&status=eq.signing')return query("select * from tonbay_payouts where id=$1 and status='signing'",[id]);
    if(path==='gb_auto_dispatch?payout_id=eq.'+id+'&select=payout_id')return query('select payout_id from gb_auto_dispatch where payout_id=$1',[id]);
    throw Error('Unexpected query');
  };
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
