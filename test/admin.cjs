const assert=require('node:assert/strict');
const crypto=require('node:crypto');
process.env.TELEGRAM_BOT_TOKEN='mock';
const ton=require('../lib/ton');
const id=crypto.randomUUID();
const source=ton.Address.parse('UQA_4SHKe8pIALeQZU7K8LF5LdlU2c8Wc8Q0wYpZfA4vxGhc').toRawString();
let claims=0;
ton.db=async(path,method,payload)=>{
 assert.equal(path,'rpc/tb_payout');
 assert.equal(method,'POST');
 assert.equal(payload.op,'claimPayout');assert.equal(payload.actor,8176178257);assert.equal(payload.ref,id);
 return claims++?[]:[{id,destination:'test',amount:100000000}];
};
const api=require('../api/deposit');
function call(uid,action){
 const params=new URLSearchParams({auth_date:String(Math.floor(Date.now()/1000)),user:JSON.stringify({id:uid})});
 const key=crypto.createHmac('sha256','WebAppData').update('mock').digest();
 params.set('hash',crypto.createHmac('sha256',key).update([...params].map(p=>p.join('=')).join('\n')).digest('hex'));
 const res={code:200,setHeader(){},status(c){this.code=c;return this},json(body){return {code:this.code,body}}};
 return api({method:'POST',body:{initData:params.toString(),uid:8176178257,id,source,action}},res);
}
(async()=>{
 for(const op of ['claimPayout','checkPayout','declinePayout','dashboard','reserves'])
  assert.equal((await call(123,op)).code,403);
 assert.equal(claims,0);
 const first=await call(8176178257,'claimPayout');
 assert.equal(first.body.message.amount,'100000000');
 assert.equal(first.body.message.payload,ton.comment('TBOUT-'+id).toBoc().toString('base64'));
 assert.equal((await call(8176178257,'claimPayout')).code,400);
 console.log('Admin API OK');
})();
