'use strict';
const {test}=require('node:test');const assert=require('node:assert/strict');const {observed,record}=require('../lib/turnkey-telemetry');
test('sign telemetry records exactly one outcome per request and never changes signing results',async()=>{
 let calls=0;const seen=[];const fields={payload:'fixture'};
 const response={activity:{status:'ACTIVITY_STATUS_COMPLETED'}};
 assert.equal(await observed(async(path,body)=>{calls++;assert.equal(path,'submit/sign_raw_payload');assert.equal(body,fields);return response},fields,async v=>seen.push(v)),response);
 const failure=Error('network');
 await assert.rejects(observed(async()=>{calls++;throw failure},fields,async v=>seen.push(v)),e=>e===failure);
 await observed(async()=>{calls++;return {activity:{status:'ACTIVITY_STATUS_PENDING'}}},fields,async v=>seen.push(v));
 assert.deepEqual(seen,[true,false,false]);assert.equal(calls,3);
 assert.equal(await observed(async()=>response,fields,async()=>{throw Error('db')}),response);
});
test('record uses fixed RPC, bounded timeout and no payload or credential in body',async()=>{
 let calls=0;const env={SUPABASE_URL:'https://mjdalmcebyupiygesibv.supabase.co',SUPABASE_SERVICE_ROLE_KEY:'fixture'};
 const fetch=async(url,opts)=>{calls++;assert.equal(url,env.SUPABASE_URL+'/rest/v1/rpc/gb_record_turnkey_sign');assert.deepEqual(JSON.parse(opts.body),{completed_ok:true});assert.equal(opts.redirect,'error');return {ok:true}};
 await record(true,{env,fetch});await record(true,{env:{...env,SUPABASE_URL:'https://wrong.example'},fetch});assert.equal(calls,1);
});
