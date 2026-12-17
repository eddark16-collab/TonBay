'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {readTon}=require('../lib/ton-read-retry');
const url='https://tonapi.io/v2/blockchain/accounts/test/transactions';
function mock(statuses,header=null){const calls=[],waits=[];return {calls,waits,io:{fetch:async(u,o)=>{calls.push(o);return {status:statuses.shift(),headers:{get:()=>header}}},sleep:async(ms)=>waits.push(ms)}}}
test('429 read retries once',async()=>{const m=mock([429,200]);assert.equal((await readTon(url,{},m.io)).status,200);assert.equal(m.calls.length,2);assert.deepEqual(m.waits,[1500])});
test('long Retry-After is not ignored',async()=>{const m=mock([429,200],'60');assert.equal((await readTon(url,{},m.io)).status,429);assert.equal(m.calls.length,1)});
test('other errors are not retried',async()=>{const m=mock([503,200]);assert.equal((await readTon(url,{},m.io)).status,503);assert.equal(m.calls.length,1)});
test('no broadcast or POST',async()=>{const m=mock([200]);await assert.rejects(readTon(url,{method:'POST'},m.io));await assert.rejects(readTon('https://toncenter.com/api/v2/sendBoc',{},m.io));assert.equal(m.calls.length,0)});
test('second 429 never triggers third request',async()=>{const m=mock([429,429,200]);assert.equal((await readTon(url,{},m.io)).status,429);assert.equal(m.calls.length,2)});
