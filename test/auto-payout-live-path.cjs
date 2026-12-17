'use strict';
// Stub every external operation before loading the server-side job.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {randomUUID,randomBytes}=require('node:crypto');
const ton=require('../lib/ton');
const turnkey=require('../lib/turnkey-payout');
const {HOT_WALLET}=require('../lib/auto-payout-config');

test('scheduler uses the DB row only, does not claim after failed checks and reconciles while paused',async t=>{
  process.env={VERCEL_ENV:'production',SUPABASE_URL:'https://mjdalmcebyupiygesibv.supabase.co',
    GB_AUTO_PAYOUTS_ENABLED:'true',TURNKEY_ORGANIZATION_ID:'mock',TURNKEY_API_PRIVATE_KEY:'mock',
    TURNKEY_API_PUBLIC_KEY:'mock',TONAPI_KEY:'mock'};
  t.mock.method(global,'fetch',async()=>{throw Error('No network')});
  const source=ton.Address.parse(HOT_WALLET).toRawString(),id=randomUUID();
  const address=new ton.Address(0,randomBytes(32));
  const row={id,telegram_id:123,amount:100000000,destination:address.toString({bounceable:false})};
  const cfg={enabled:false,source_raw:null};
  let valid=false,monitor='paused',claims=0,sends=0,open=[];
  const checked=new Date().toISOString();
  t.mock.method(ton,'db',async(path,method,data)=>{
    if(path==='rpc/gb_take_auto_ticket')return true;
    if(path.startsWith('gb_auto_payout_attempts?'))return open;
    if(path.startsWith('gb_auto_payout_config?')){
      if(method==='PATCH')Object.assign(cfg,data,{enabled_at:checked});
      return [cfg];
    }
    if(path.startsWith('gb_auto_monitor?')){
      if(method==='PATCH')monitor=data.state;
      return [{state:monitor,checked}];
    }
    if(path.startsWith('tonbay_payouts?status=eq.signing'))return [];
    if(path.startsWith('gb_auto_candidates?'))return [row];
    if(path==='rpc/tb_reserves')return {liabilities:'100000000'};
    if(path==='rpc/gb_auto_claim'){
      assert.equal(data.ref,id);
      assert.equal(data.expected_source,source);
      claims++;
      open=[{...row,payout_id:id,source_raw:source,claimed_at:checked}];
      return open;
    }
    throw Error('Unexpected database call');
  });
  t.mock.method(turnkey,'productionSigner',async()=>({
    async preflight(to){
      if(to)assert.ok(to.equals(address));
      return {active:valid,recipientActive:valid,observed_at:checked,network:'mainnet',
        source,treasuryNano:'1000000000',hotNano:'200000000'};
    },
    async submitOnce(job){
      sends++;
      assert.deepEqual(job,{idempotencyKey:id,memo:'TBOUT-'+id,amount:'100000000',destination:row.destination,source});
    }
  }));
  t.mock.method(require('../lib/auto-payout-reconcile'),'reconcile',async a=>{
    assert.equal(a.payout_id,id);
    return {confirmed:true};
  });
  const job=require('../lib/auto-payout-job');
  const api=require('../api/cron-deposits');
  const call=()=>api({method:'POST',headers:{},body:{action:'autoPayoutTick',ticket:randomUUID(),
    id:randomUUID(),amount:10000000000,destination:HOT_WALLET}},{
    setHeader(){},status(code){return {json(){return code}}}
  });
  assert.ok((await job.control('enable')).error);
  assert.equal(cfg.enabled,false);
  valid=true;
  assert.ok((await job.control('check')).result);
  assert.equal(cfg.enabled,false);
  assert.ok((await job.control('enable')).result);
  assert.equal(cfg.enabled,true);
  valid=false;
  assert.equal(await call(),503);
  assert.equal(claims,0);
  valid=true;
  assert.equal(await call(),200);
  assert.equal(monitor,'await_chain_verification');
  assert.equal(claims,1);
  assert.equal(sends,1);
  assert.ok((await job.control('pause')).result);
  assert.equal(await call(),200);
  assert.equal(monitor,'confirmed');
  assert.equal(sends,1);
  assert.equal(global.fetch.mock.callCount(),0);
});
