const assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');
const gifts=require('../lib/gifts'),ton=require('../lib/ton');
const id=randomUUID(), item=randomUUID(), wanted=randomUUID();
let locked=true,recorded=[];
const rows=[{id:item,slug:'One-1',owner_id:11,receipt:'A'},{id:wanted,slug:'Two-2',owner_id:12,receipt:'B'}];
ton.db=async (path,method,body)=>{
 if(path.startsWith('tb_live_deals?'))return [{seller:11,item,wanted,kind:'swap'}];
 if(path.startsWith('tonbay_gifts?'))return rows;
 recorded.push(body);
 return {result:'ok'};
};
gifts.custody=async()=>({id:'business'});
gifts.uniqueGifts=async function*(){
 for(const r of rows)yield {gift:{name:r.slug},owned_gift_id:r.receipt,can_be_transferred:true,
   next_transfer_date:locked&&r.id===wanted?Date.now()/1000+500:null};
};
require.cache[require.resolve('../lib/telegram')].exports=x=>x==='buyer'?{id:12}:null;
const api=require('../api/gifts');
async function request(op,body={}){
 const res={code:200,setHeader(){},status(s){this.code=s;return this},json(payload){return [this.code,payload]}};
 return api({method:'POST',body:{initData:'buyer',action:'club',op,...body}},res);
}
(async()=>{
 assert.equal((await request('read',{initData:''}))[0],401);
 for(const op of ['admit','start','publish','draw'])assert.equal((await request(op,{person:8176178257}))[0],403);
 assert.equal((await request('raise',{id,nano:'1.1'}))[0],400);
 assert.equal((await request('cancelBook',{round:'bad'}))[0],400);
 assert.equal((await request('acceptSwap',{id,wanted:item}))[0],409);
 assert.match((await request('acceptSwap',{id,wanted}))[1].error,/cooldown/);
 assert.deepEqual(recorded,[]);
 locked=false;
 assert.equal((await request('acceptSwap',{id,wanted,person:11}))[1].result,'ok');
 assert.equal(recorded[0].person,12);
 assert.equal(recorded[0].p.wanted,wanted);
 const round=randomUUID();
 assert.equal((await request('cancelBook',{round,person:11}))[1].result,'ok');
 assert.deepEqual(recorded.at(-1),{person:12,expected:round});
 console.log('Club authentication, cancellation and live inventory checks OK');
})();
