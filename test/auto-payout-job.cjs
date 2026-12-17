'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {randomUUID,randomBytes}=require('node:crypto');
const {WalletContractV4,beginCell}=require('@ton/ton');
const {validateWallet}=require('../lib/auto-payout-mainnet');
const {production,productionReady,HOT_WALLET}=require('../lib/auto-payout-config');
const {productionSigner}=require('../lib/turnkey-payout');
const ton=require('../lib/ton');
const productionUrl='https://mjdalmcebyupiygesibv.supabase.co';
const hot=ton.Address.parse(HOT_WALLET).toRawString();

test('V4R2 requires active, fresh state, exact wallet, expected sequence and fee buffer',()=>{
  const make=()=>WalletContractV4.create({workchain:0,publicKey:randomBytes(32)});
  const wallet=make();
  const data=beginCell().storeUint(1,32).storeSlice(wallet.init.data.beginParse().skip(32)).endCell();
  const account={state:'active',sync_utime:500,balance:'200000000',
    code:wallet.init.code.toBoc().toString('base64'),data:data.toBoc().toString('base64')};
  assert.equal(validateWallet(wallet,account,1,500).seqno,1);
  for(const patch of [{state:'uninitialized'},{sync_utime:420},{balance:'199999999'},{code:account.data},
    {data:wallet.init.data.toBoc().toString('base64')}]){
    assert.throws(()=>validateWallet(wallet,{...account,...patch},1,500));
  }
  assert.throws(()=>validateWallet(make(),account,1,500));
  assert.throws(()=>validateWallet(wallet,account,2,500));
});

test('production signer rejects preview, beta, wrong Vercel project and missing keys',async t=>{
  const env={VERCEL_ENV:'production',SUPABASE_URL:productionUrl,GB_AUTO_PAYOUTS_ENABLED:'true',TONAPI_KEY:'fake'};
  t.mock.method(global,'fetch',async()=>{throw Error('unexpected network call')});
  for(const patch of [{VERCEL_ENV:'preview'},{SUPABASE_URL:'https://wyedomdyknwvkfylljpf.supabase.co'},
    {VERCEL_PROJECT_ID:'other'},{}]){
    process.env={...env,...patch};
    assert.equal(productionReady(),false);
    assert.equal(production(),!Object.keys(patch).length);
    await assert.rejects(productionSigner(),/Production signing unavailable/);
  }
  assert.equal(global.fetch.mock.callCount(),0);
});

test('only a one-use ticket starts a tick, no caller input becomes a payment, pause works without keys',async t=>{
  process.env={VERCEL_ENV:'production',SUPABASE_URL:productionUrl,GB_AUTO_PAYOUTS_ENABLED:'true'};
  const ticket=randomUUID(),cfg={enabled:false,source_raw:null};
  let consumed=false,checked,claims=0;
  t.mock.method(ton,'db',async(path,method,data)=>{
    if(path==='rpc/gb_take_auto_ticket'){
      if(consumed||data.ticket!==ticket)return false;
      consumed=true;return true;
    }
    if(path.startsWith('gb_auto_payout_attempts?'))return [];
    if(path.startsWith('gb_auto_monitor?')){checked=data.state;return []}
    if(path.startsWith('gb_auto_payout_config?')){
      if(method==='PATCH')Object.assign(cfg,data);
      return [cfg];
    }
    claims++;throw Error('unexpected DB action');
  });
  const api=require('../api/cron-deposits');
  const job=require('../lib/auto-payout-job');
  const call=token=>api({method:'POST',headers:{},body:{action:'autoPayoutTick',ticket:token,id:randomUUID(),amount:'100000000'}},
    {setHeader(){},status(code){return {json(){return code}}}});
  assert.equal(await call('not-a-valid-ticket'),401);
  assert.equal(await call(randomUUID()),401);
  assert.equal(await call(ticket),200);
  assert.equal(checked,'paused');
  assert.equal(await call(ticket),401);
  assert.ok((await job.control('enable')).error);
  cfg.enabled=true;cfg.source_raw=hot;
  consumed=false;
  assert.equal(await call(ticket),200);
  assert.equal(checked,'configuration_blocked');
  assert.ok((await job.control('pause')).result);
  assert.equal(cfg.enabled,false);
  assert.equal(claims,0);
});
