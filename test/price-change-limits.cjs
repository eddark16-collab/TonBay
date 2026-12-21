'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const read=name=>fs.readFileSync(path.join(__dirname,'..',name),'utf8');
test('price change fee requires separate confirmation and exact server quote',async()=>{
 const html=read('index.html'),snippet=html.slice(html.indexOf('const priceChangeKeys=new Map();'),html.indexOf('function askListingPrice('));
 const calls=[],confirmations=[];let accepted=false,quote='100000000',mode='fee_required';
 const run=new Function('giftRequest','confirm','crypto','formatTon',snippet+';return requestListingChange');
 const change=run(async data=>{calls.push(data);return data.confirmedPriceFee?{result:'ok'}:{result:mode,feeNano:quote}},msg=>{confirmations.push(msg);return accepted},{randomUUID:()=> 'key'},x=>x+' TON');
 const gift={id:'item',offer:'listing',slug:'Gift-1'};
 mode='ok';assert.equal((await change(gift,'edit','123')).result,'ok');assert.equal(confirmations.length,0);
 mode='fee_required';assert.equal((await change(gift,'edit','124')).result,'cancelled');assert.equal(calls.length,2);
 accepted=true;assert.equal((await change(gift,'edit','124')).result,'ok');
 assert.equal(calls.at(-1).priceChangeFee,'100000000');assert.equal(calls.at(-1).confirmedPriceFee,true);assert.equal(calls.at(-1).requestKey,'key');
 quote='200000000';await assert.rejects(change(gift,'edit','125'),/fee unavailable/);
});
test('database and API preserve shared balance lock, three free edits and explicit approval',()=>{
 const sql=read('db/price-change-limits.sql'),api=read('api/gifts.js');
 for(const text of ['edits>=3','pg_advisory_xact_lock(person)','fee>approved_fee','tonbay_available(person)<fee','primary key(payer,item)','enable row level security','priceChangeRevenue',"'Price change',-amount"])assert.ok(sql.includes(text),text);
 assert.ok(api.includes("req.body.confirmedPriceFee!==true"));assert.ok(api.includes("approved!=='100000000'"));
});
