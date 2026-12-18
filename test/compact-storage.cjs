'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const source=fs.readFileSync(path.join(__dirname,'../storage.js'),'utf8');
const helpers=source.slice(source.indexOf('function storageCollectionGroups('),source.indexOf('let storageGrouped='));
const {storageCollectionGroups,storageVisibleEstimate}=new Function(helpers+';return {storageCollectionGroups,storageVisibleEstimate}')();
test('groups preserve all gifts and original ordering within collections',()=>{
 const gifts=[{id:1,c:'A'},{id:2,c:'B'},{id:3,c:'A'}];
 assert.equal(JSON.stringify(storageCollectionGroups(gifts,g=>g.c).map(([c,a])=>[c,a.map(g=>g.id)])),JSON.stringify([['A',[1,3]],['B',[2]]]));
});
test('estimate counts exact loaded floors and excludes missing prices',()=>{
 const holdings=[{c:'A',delivery:'stored',offer:'x',price:'100000005',state:'listed'},{c:'A',delivery:'stored',state:'stored'},{c:'B',state:'locked'}];
 const market=[{c:'A',offer:'y',delivery:'stored',price:'100000001'},{c:'B',offer:'z',delivery:'delivered',price:'1'}];
 const r=storageVisibleEstimate(holdings,market,g=>g.c,g=>g.state);
 assert.equal(r.total,200000002n);assert.equal(r.priced,2);assert.equal(r.count,3);assert.equal(r.listed,1);assert.equal(r.available,1);
});
test('invalid and unsafe numeric prices are ignored rather than guessed',()=>{
 const r=storageVisibleEstimate([{c:'A'}],[{c:'A',offer:'a',delivery:'stored',price:Number.MAX_SAFE_INTEGER+1},{c:'A',offer:'b',delivery:'stored',price:'oops'}],g=>g.c,()=> 'stored');
 assert.equal(r.total,0n);assert.equal(r.priced,0);
});
