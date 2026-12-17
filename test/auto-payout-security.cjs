'use strict';
const assert=require('node:assert/strict');
const {test}=require('node:test');
const {randomUUID,randomBytes}=require('node:crypto');
const {WalletContractV4}=require('@ton/ton');
const {checkSigner}=require('../lib/turnkey-payout');
const {createSigner}=require('../lib/auto-payout-signer');

test('no Turnkey traffic outside the disabled beta environment',async()=>{
  let traffic=0;
  const fetch=global.fetch;
  global.fetch=async()=>{traffic++;throw Error('unexpected network call')};
  try{
    process.env.GB_AUTO_PAYOUTS_ENABLED='true';
    await assert.rejects(checkSigner(),/disabled beta/);
    process.env.GB_AUTO_PAYOUTS_ENABLED='false';
    process.env.SUPABASE_URL='https://other.invalid';
    await assert.rejects(checkSigner(),/disabled beta/);
    assert.equal(traffic,0);
  }finally{global.fetch=fetch}
});

test('signer blocks tampering, a spent claim, paused sends and bad signatures',async()=>{
  const wallet=WalletContractV4.create({workchain:0,publicKey:randomBytes(32)});
  const recipient=WalletContractV4.create({workchain:0,publicKey:randomBytes(32)}).address;
  const source=wallet.address.toRawString(),destination=recipient.toString({bounceable:false});
  const id=randomUUID(),amount='100000000';
  const request={idempotencyKey:id,source,destination,amount,memo:'TBOUT-'+id};
  const a={payout_id:id,telegram_id:12,destination,amount,source_raw:source,verified_hash:null,claimed_at:new Date().toISOString()};
  const p={id,telegram_id:12,destination,amount,status:'signing',tx_hash:null,claimed_at:a.claimed_at};
  let signed=0,sent=0,paused=false,spent=false,seqno=1;
  const params={wallet,network:'sandbox',enabled:()=>!paused,
    db:async path=>{
      if(path.startsWith('gb_auto_payout_attempts?'))return [a];
      if(path.startsWith('tonbay_payouts?'))return [p];
      if(path.startsWith('gb_auto_payout_config?'))return [{enabled:true,source_raw:source}];
      if(path.startsWith('gb_auto_dispatch?'))return spent?[{payout_id:id}]:[];
      throw Error('Unexpected RPC');
    },
    inspect:async()=>({source,active:true,recipientActive:true,network:'sandbox',seqno,hotNano:'200000000',treasuryNano:'0'}),
    sign:async()=>{signed++;return Buffer.alloc(64)},broadcast:async()=>{sent++}};
  assert.throws(()=>createSigner({...params,network:'mainnet'}));
  const s=createSigner(params);
  for(const change of [{source:'other'},{memo:'wrong'},{amount:'100000001'},{destination:recipient.toString({testOnly:true})},
    {destination:wallet.address.toString({bounceable:false})},{idempotencyKey:randomUUID()}]){
    await assert.rejects(s.submitOnce({...request,...change}));
  }
  paused=true;await assert.rejects(s.submitOnce(request));paused=false;
  spent=true;await assert.rejects(s.submitOnce(request));spent=false;
  seqno=0;await assert.rejects(s.submitOnce(request));seqno=1;
  p.telegram_id=99;await assert.rejects(s.submitOnce(request));p.telegram_id=a.telegram_id;
  assert.equal(signed,0);
  await assert.rejects(s.submitOnce(request),/verification failed/);
  assert.equal(signed,1);assert.equal(sent,0);
});
