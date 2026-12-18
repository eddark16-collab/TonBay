'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const source=fs.readFileSync(path.join(__dirname,'../insights.js'),'utf8');
const code=source.slice(source.indexOf('function giftSaleNano('),source.indexOf('function giftDetailIcon('));
const {giftSaleNano,giftSalePoints,giftSaleStats}=new Function(code+';return {giftSaleNano,giftSalePoints,giftSaleStats}')();
test('price history rejects missing, invalid, future and unsafe prices',()=>{
 const now=Date.parse('2026-12-18T12:00:00Z');
 const p=giftSalePoints([['2026-12-17T00:00:00Z','100000001'],['bad',1],['2026-12-19T00:00:00Z',100],['2026-12-17T00:00:00Z',-1],['2026-12-17T00:00:00Z',Number.MAX_SAFE_INTEGER+1]],'all',now);
 assert.equal(p.length,1);assert.equal(p[0].nano,100000001n);assert.equal(giftSaleNano('9007199254740999'),9007199254740999n);
 assert.equal(giftSalePoints(null).length,0);
});
test('period filters use only recorded sales and retain exact nano amounts',()=>{
 const now=Date.parse('2026-12-18T12:00:00Z');
 const data=[['2026-12-17T00:00:00Z','100000001'],['2026-11-25T00:00:00Z','300000003'],['2026-12-15T00:00:00Z','200000002'],['2026-10-10T00:00:00Z','400000004']];
 assert.equal(giftSalePoints(data,'7d',now).length,2);
 assert.equal(giftSalePoints(data,'30d',now).length,3);
 const stats=giftSaleStats(giftSalePoints(data,'all',now));
 assert.equal(stats.low,100000001n);assert.equal(stats.high,400000004n);assert.equal(stats.latest,100000001n);assert.equal(giftSaleStats([]),null);
});
test('existing trading callbacks and metadata fallback remain intact',()=>{
 for(const fragment of ["tradeGift(g,'buy')","bidAction('bid',g)","setPriceWatch(g)","shareListing(g)","storageDetails(g,body,actions,dialog)","addCollectionOfferPanel(g,own,body,dialog)","if(validRarity(n))setRarity(item.badge,n)"])assert.ok(source.includes(fragment));
});
