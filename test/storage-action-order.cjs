'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const html=fs.readFileSync(path.join(__dirname,'../index.html'),'utf8');
const storage=html.slice(html.indexOf('<section id="storage-gifts">'),html.indexOf('<section id="storage-offers"'));
test('direct gift actions precede valuation and search',()=>{
 assert.ok(storage.indexOf('gb-storage-direct-actions')<storage.indexOf('id="gb-storage-summary"'));
 assert.ok(storage.indexOf('id="gb-storage-summary"')<storage.indexOf('id="storage-tools"'));
 assert.ok(!storage.includes('storage-actions-menu'));
});
test('all five gift actions retain their original callbacks',()=>{
 for(const action of ["toggleGiftHelp(true)","pickStoredGift('withdraw')","pickStoredGift('share')","pickStoredGift('sell')","openClub('deals')"])assert.ok(storage.includes(action));
 assert.ok(storage.includes('id="gb-storage-value"'));assert.ok(storage.includes('id="gb-storage-priced"'));
});
