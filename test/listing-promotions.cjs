'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const read=name=>fs.readFileSync(path.join(__dirname,'..',name),'utf8');
test('promotion requires ownership, confirmation, and one request key on uncertain retry',async()=>{
 const source=read('exchange.js'),calls=[],messages=[],confirms=[];
 const snippet=source.slice(source.indexOf('const promotionRequests=new Map();'),source.indexOf('function selectGifts(){'));
 const g={id:'item',offer:'offer',slug:'Test-1'},owned=[g];
 let fail=true;
 const run=new Function('ownMarket','confirm','giftRequest','crypto','alert','window','renderGifts','refreshBalance','refreshGifts','g',`let trading=false,promotionReady=true;${snippet};return {promoteListing,promoted}`);
 const t=run(owned,x=>{confirms.push(x);return true},async x=>{calls.push(x);if(fail)throw Error('timeout');return {result:'ok',expiresAt:new Date(Date.now()+86400000).toISOString()}},{randomUUID:()=> 'request-key'},x=>messages.push(x),{},()=>{},async()=>{},async()=>{},g);
 await t.promoteListing({id:'other',offer:'other'});assert.equal(calls.length,0);
 await t.promoteListing(g);assert.equal(calls.length,1);assert.equal(calls[0].confirmed,true);assert.match(confirms[0],/2 TON/);
 fail=false;await t.promoteListing(g);assert.equal(calls[1].requestKey,calls[0].requestKey);assert.equal(t.promoted(g),true);
 await t.promoteListing(g);assert.equal(calls.length,2);
});
test('database uses shared spend lock, exact price, history and restricted grants',()=>{
 const sql=read('db/listing-promotions.sql'),api=read('api/gifts.js');
 for(const snippet of ['pg_advisory_xact_lock(person)','for update','tonbay_available(person)<2000000000','enable row level security','from public,anon,authenticated','grant execute on function public.gb_promote_listing','promotionRevenue','union all select created_at,request_id,\'Promotion\''])assert.ok(sql.includes(snippet),snippet);
 assert.ok(api.includes("req.body.confirmed!==true"));
 assert.ok(api.includes("person:uid,item_id:id,expected:offer,request_key:key"));
});
