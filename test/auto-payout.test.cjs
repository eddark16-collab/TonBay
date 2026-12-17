'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {assess}=require('../lib/auto-payout-policy');
const {processQueued}=require('../lib/auto-payout-worker');
const p={id:'example',status:'queued',amount:'100000000',destination:'test-only'};
const good={enabled:true,sourceVerified:true,signerReady:true,securityClear:true,destinationVerified:true,unresolvedSigning:false,walletNano:'100000000000',liabilitiesNano:'50000000000',userDailyNano:'0',globalDailyNano:'0'};
test('eligible exact nanoTON and inclusive upper limit',()=>{
 assert.equal(assess(p,good).route,'auto');
 assert.equal(assess({...p,amount:'10000000000'},good).route,'auto');
 assert.equal(assess({...p,amount:'10000000001'},good).route,'manual');
});
test('fails closed when disabled, unknown custody, security, missing data or signing',()=>{
 for(const patch of [{enabled:false},{sourceVerified:false},{signerReady:false},{securityClear:false},{destinationVerified:false},{unresolvedSigning:true},{walletNano:null}])assert.notEqual(assess(p,{...good,...patch}).route,'auto');
 assert.equal(assess({...p,status:'signing'},good).route,'hold');
});
test('daily limits and reserve buffer',()=>{
 assert.equal(assess(p,{...good,userDailyNano:'9950000000'}).reason,'daily_limit');
 assert.equal(assess(p,{...good,globalDailyNano:'50000000000'}).reason,'daily_limit');
 assert.equal(assess(p,{...good,walletNano:'50000000000'}).reason,'insufficient_reserves');
});
test('claim conflict never submits',async()=>{
 const result=await processQueued(p,good,{claim:async()=>null,signer:{submitOnce:async()=>assert.fail('must not submit')}});
 assert.equal(result.reason,'claim_conflict');
});
test('submission uses immutable request and never retries ambiguous errors',async()=>{
 let calls=0;
 const result=await processQueued(p,good,{claim:async()=>({...p,status:'signing'}),signer:{submitOnce:async request=>{calls++;assert.equal(request.memo,'TBOUT-example');assert.equal(request.idempotencyKey,p.id);throw Error('timeout')}}});
 assert.equal(calls,1);assert.equal(result.reason,'unknown_submission_reconcile');
});
test('successful submission is not confirmation of payment',async()=>{
 const result=await processQueued(p,good,{claim:async()=>({...p,status:'signing'}),signer:{submitOnce:async()=>{}}});
 assert.equal(result.reason,'await_chain_verification');
});

test('reject invalid or sub-minimum amounts without rounding',()=>{
 for(const amount of ['99999999','0.1','-1','abc',null])assert.notEqual(assess({...p,amount},good).route,'auto');
});
test('daily caps are inclusive at the exact nanoTON boundary',()=>{
 assert.equal(assess(p,{...good,userDailyNano:'9900000000'}).route,'auto');
 assert.equal(assess(p,{...good,userDailyNano:'9900000001'}).reason,'daily_limit');
 assert.equal(assess(p,{...good,globalDailyNano:'49900000000'}).route,'auto');
 assert.equal(assess(p,{...good,globalDailyNano:'49900000001'}).reason,'daily_limit');
});
test('claim mismatch prevents submission for any changed immutable field',async()=>{
 const context={...good,sourceRaw:'mock-source'};
 for(const patch of [{id:'wrong'},{telegram_id:123},{source_raw:'wrong'},{amount:'200000000'},{destination:'wrong'},{status:'paid'}]){
  const result=await processQueued(p,context,{claim:async()=>({...p,status:'signing',source_raw:context.sourceRaw,...patch}),signer:{submitOnce:async()=>assert.fail('unexpected submit')}});
  assert.equal(result.reason,'claim_mismatch_reconcile');
 }
});
test('disabled worker neither claims nor submits',async()=>{
 const result=await processQueued(p,{...good,enabled:false},{claim:async()=>assert.fail('unexpected claim'),signer:{submitOnce:async()=>assert.fail('unexpected submit')}});
 assert.equal(result.reason,'disabled');
});
