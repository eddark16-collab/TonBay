const {randomUUID}=require('node:crypto');
const assert=require('node:assert/strict');
const ton=require('../lib/ton');
const gifts=require('../lib/gifts');
const pending={id:randomUUID(),slug:'Book-1',receipt:'private',owner_id:7};
const inspected=[],messages=[];
let valid=randomUUID(),locked=true;
ton.db=async (path,method,body)=>{
 if(path==='rpc/tb_take_tick'){
   if(!valid||valid!==body.ticket) return false;
   valid=null;
   return true;
 }
 if(path.startsWith('tonbay_gifts?'))return [pending];
 if(path==='rpc/tb_inspected'){inspected.push(body);return true}
 if(path==='rpc/tb_batch')return [{id:'mock',recipient:7,body:'Test only'}];
 if(path==='tb_alerts?id=eq.mock')return [];
 throw Error('Unexpected path');
};
gifts.telegram=async(op,args)=>{assert.equal(op,'sendMessage');messages.push(args)};
gifts.custody=async()=>({id:'business'});
gifts.uniqueGifts=async function*(){
 yield {owned_gift_id:'other',gift:{name:'Book-1'},can_be_transferred:true};
 yield {owned_gift_id:'private',gift:{name:'Book-1',symbol:{rarity_per_mille:3}},can_be_transferred:true,
   next_transfer_date:locked?Math.ceil(Date.now()/1000)+1000:undefined};
};
const api=require('../api/gifts');
async function run(ticket){
 const res={code:200,setHeader(){},status(c){this.code=c;return this},json(){return this.code},end(){return this.code}};
 return api({method:'POST',body:{action:'alertTick',ticket}},res);
}
(async()=>{
 const original=valid;
 assert.equal(await run(randomUUID()),401);
 assert.equal(messages.length,0);
 assert.equal(await run(original),200);
 assert.equal(await run(original),401);
 assert.equal(inspected[0].transferable,false);
 assert.equal(inspected[0].rarities.symbolRarity,3);
 assert.deepEqual(messages,[{chat_id:7,text:'TonBay · Test only'}]);
 locked=false;valid=randomUUID();
 assert.equal(await run(valid),200);
 assert.equal(inspected[1].transferable,true);
 assert.equal(inspected[1].next_date,null);
 console.log('Worker credentials, Telegram recheck and mocked delivery passed');
})();
