const {test}=require('node:test');const assert=require('node:assert/strict');const {adminPro,reportParams,actionParams}=require('../lib/admin-pro');
test('admin pro validates exact sections, date bounds, target and explicit action confirmations',()=>{
 assert.equal(reportParams('dashboard',{days:100}),null);assert.deepEqual(reportParams('dashboard',{days:7,ignored:'x'}),{days:7});assert.equal(reportParams('referrals',{from:'2026-02-30',to:'2026-03-01'}),null);
 assert.equal(actionParams('confirm',{id:'00000000-0000-4000-8000-000000000001',confirmation:'yes'}),null);assert.equal(actionParams('lock',{target:'8176178257',confirmation:'8176178257',reason:'fixture reason'}),null);assert.equal(actionParams('lock',{target:'123',confirmation:'124',reason:'fixture reason'}),null);
});
test('admin pro never calls DB for non-admin or write outside production',async()=>{
 let calls=0;const db=async()=>{calls++;return {ok:true}};const res=()=>({code:200,status(c){this.code=c;return this},json(body){return {code:this.code,body}}});
 const write={action:'adminProAction',operation:'lock',params:{target:'123',confirmation:'123',reason:'fixture reason'}};
 assert.equal((await adminPro(write,123,res(),db,()=>true)).code,403);assert.equal((await adminPro(write,8176178257,res(),db,()=>false)).code,403);assert.equal(calls,0);
 assert.equal((await adminPro(write,8176178257,res(),db,()=>true)).code,200);assert.equal(calls,1);
});
