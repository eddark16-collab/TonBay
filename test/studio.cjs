const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const math=require('../trade-math');
const calc=(c,t,bps=200)=>math.calculate(math.parse(c),math.parse(t),bps);
const sample=calc('234','269');
assert.equal(math.format(sample.profit),'29.62');
assert.equal(sample.roi,'+12.66%');
assert.equal(math.format(calc('234','269',190).profit),'29.889');
assert.equal(math.format(calc('234','200').profit),'−38');
assert.equal(calc('0','1').roi,'—');
for(const bad of ['-1','1e3','NaN','0.9999999999','10001','','2,3.4'])assert.equal(math.parse(bad),null);
for(const fee of [120,140,160,180,190,200]){
 for(const cost of [1n,50n,799999999n,12345678900n]){
  const wanted=2936471n;
  const {target}=math.calculate(cost,1n,fee,3n,wanted);
  assert.ok(math.calculate(cost,target,fee,3n).profit>=wanted);
  assert.ok(math.calculate(cost,target-1n,fee,3n).profit<wanted);
 }
}
assert.equal(calc('10000','10000').breakEven,null);
process.env.TELEGRAM_BOT_TOKEN='test-only';
process.env.GEMBAY_SUPPORT_ADMIN_ID='51';
process.env.GEMBAY_SUPPORT_BOT_TOKEN='support-test-only';
process.env.GEMBAY_SUPPORT_WEBHOOK_SECRET='testing';
const ticket=crypto.randomUUID(),log=[];
const ton=require('../lib/ton');
let delivery=0;
global.fetch=async()=>{delivery++;return {ok:true,json:async()=>({ok:true})}};
ton.db=async(path,method,data)=>{
 log.push({path,data});
 if(path.startsWith('gb_support_tickets?'))return path.includes('uid=eq.99')?[]:[{uid:22,id:ticket,status:'open',category:'security',photo:'secret'}];
 if(path.startsWith('gb_support_messages?'))return [{sender:'customer',body:'Hello'}];
 if(path==='rpc/gb_support_open')return {id:ticket,duplicate:log.filter(e=>e.data?.nonce===data.nonce).length>1};
 if(path==='rpc/gb_support_change')return log.filter(e=>e.data?.event_key===data.event_key).length>1?{duplicate:true}:{ok:true};
 if(path.startsWith('rpc/gb_'))return {ok:true};
 throw Error(path);
};
const gifts=require('../api/gifts'),support=require('../api/support-admin'),hook=require('../api/support-webhook');
function signed(uid,age=0){
 const params=new URLSearchParams({auth_date:String(Math.floor(Date.now()/1000)-age),user:JSON.stringify({id:uid})});
 const key=crypto.createHmac('sha256','WebAppData').update('test-only').digest();
 params.set('hash',crypto.createHmac('sha256',key).update([...params].map(p=>p.join('=')).join('\n')).digest('hex'));
 return params.toString();
}
function call(api,uid,body={},age=0,headers={}){
 const res={code:200,setHeader(){},status(c){this.code=c;return this},json(data){return {code:this.code,data}}};
 return api({method:'POST',headers,body:{action:'studio',uid:51,initData:signed(uid,age),...body}},res);
}
(async()=>{
 assert.equal((await call(gifts,22,{initData:'bad',op:'security'})).code,401);
 assert.equal((await call(gifts,22,{op:'channel',enabled:true})).code,403);
 assert.equal((await call(gifts,22,{op:'lock',confirm:true},360)).code,403);
 assert.equal((await call(gifts,22,{op:'lock'})).code,400);
 assert.equal((await call(gifts,22,{op:'analysis',id:'bad'})).code,400);
 assert.equal((await call(gifts,22,{op:'pnl',days:1000})).code,400);
 assert.equal((await call(support,22,{action:'view',id:ticket})).code,403);
 assert.equal((await call(support,22,{action:'priority',id:ticket})).code,403);
 assert.equal((await call(hook,22,{})).code,401);
 assert.equal(log.length,0);
 await call(gifts,22,{op:'analysis',id:ticket,person:51});
 assert.equal(log.at(-1).data.person,22);
 await call(gifts,22,{op:'security',activate:true});
 assert.equal(log.at(-1).data.activate,false);
 assert.equal((await call(support,99,{action:'thread',id:ticket})).code,404);
 const {data}=await call(support,22,{action:'thread',id:ticket});
 assert.equal(data.ticket.photo,undefined);assert.equal(data.ticket.uid,undefined);
 assert.equal(data.messages[0].body,'Hello');
 const r={action:'reply',id:ticket,answer:'Test',requestId:crypto.randomUUID(),revision:0};
 assert.equal((await call(support,22,r)).code,403);
 assert.equal((await call(support,51,r)).data.delivered,true);
 assert.equal((await call(support,51,r)).data.duplicate,true);
 assert.equal(delivery,1);
 const create={action:'new',requestId:crypto.randomUUID(),category:'ton',body:'Test payment issue',uid:99};
 assert.equal((await call(support,22,{...create,body:''})).code,400);
 assert.equal((await call(support,22,create)).data.id,ticket);
 assert.equal(log.at(-1).data.person,22);
 assert.equal((await call(support,22,create)).data.id,ticket);
 assert.equal(delivery,2);
 console.log('Net ROI, fees, limits, ownership, session age, operator permissions and duplicate delivery passed.');
})().catch(e=>{console.error(e);process.exitCode=1});
