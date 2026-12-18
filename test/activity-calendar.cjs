'use strict';
const {test}=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs');const path=require('node:path');
const source=fs.readFileSync(path.join(__dirname,'../activity-center.js'),'utf8');
const code=source.slice(source.indexOf('function activityDayKey'),source.indexOf('const root='));
const {activityDayKey,groupActivityDays,activityDayLabel}=new Function(code+';return {activityDayKey,groupActivityDays,activityDayLabel}')();
test('groups local calendar days, not UTC dates, and retains every item',()=>{
 const now=new Date(2026,11,18,12),items=[{id:1,at:new Date(2026,11,17,23,59)},{id:2,at:new Date(2026,11,18,0,1)},{id:3,at:new Date(2026,11,18,11)},{id:4,at:null}];
 const groups=groupActivityDays(items,x=>x.at,now,'all');assert.equal(JSON.stringify(groups.map(([k,v])=>[k,v.map(x=>x.id)])),JSON.stringify([['2026-12-18',[2,3]],['2026-12-17',[1]],['unknown',[4]]]));
 assert.equal(activityDayLabel('2026-12-18',now),'Today');assert.equal(activityDayLabel('2026-12-17',now),'Yesterday');assert.equal(activityDayKey('bad'),'unknown');
});
test('today, yesterday, last seven calendar days and exact day filters',()=>{
 const now=new Date(2026,11,18,12);const items=[18,17,12,11,19].map(d=>({at:new Date(2026,11,d,12)}));const get=x=>x.at;
 const count=p=>groupActivityDays(items,get,now,p).reduce((n,[,a])=>n+a.length,0);
 assert.equal(count('today'),1);assert.equal(count('yesterday'),1);assert.equal(count('week'),3);assert.equal(count('day:2026-12-11'),1);assert.equal(count('all'),5);assert.equal(count('day:2026-12-01'),0);
});
test('year boundary uses calendar date arithmetic',()=>{
 const now=new Date(2027,0,1,1);assert.equal(activityDayLabel('2026-12-31',now),'Yesterday');
 assert.equal(groupActivityDays([{at:new Date(2026,11,26,23)}],x=>x.at,now,'week').length,1);
});
