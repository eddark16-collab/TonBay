const assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');
const ton=require('../lib/ton');
const gifts=require('../lib/gifts');
const rows=[1,2].map(n=>({id:randomUUID(),owner_id:2,slug:'Gift-'+n,receipt:String(n),offer:randomUUID(),price:100000000}));
let admitted=true,available=2,locked=false,operations=[],seen;
ton.db=async (path,method,payload)=>{
 if(path.startsWith('tb_beta?'))return [{admitted}];
 if(path.startsWith('tonbay_gifts?'))return rows;
 if(path==='rpc/tb_take_tick') return false;
 operations.push(path);seen=payload;
 return 'ok';
};
gifts.custody=async()=>({id:'connection'});
gifts.uniqueGifts=async function*(){
 for(const r of rows.slice(0,available))yield {owned_gift_id:r.receipt,gift:{name:r.slug},can_be_transferred:true,
   next_transfer_date:locked?Math.ceil(Date.now()/1000)+60:null};
};
require.cache[require.resolve('../lib/telegram')].exports=data=>data==='buyer'?{id:1}:data==='seller'?{id:2}:null;
process.env.TONBAY_BULK_BUY_ENABLED='true';
const api=require('../api/gifts');
const cart=rows.map(r=>({id:r.id,offer:r.offer,nano:String(r.price)}));
async function call(body){
 const res={code:200,setHeader(){},status(code){this.code=code;return this},json(data){return [this.code,data]},end(){return [this.code]}};
 return api({method:'POST',body:{action:'bulkBuy',initData:'buyer',...body,items:(body.items||cart).map(x=>({...x,price:x.nano}))}},res);
}
(async()=>{
 assert.equal((await call({initData:null}))[0],401);
 assert.equal((await call({action:'alertTick',ticket:randomUUID()}))[0],401);
 assert.equal((await call({items:[cart[0],cart[0]]}))[0],400);
 assert.equal((await call({items:[{...cart[0],nano:'0'}]}))[0],400);
 assert.equal((await call({items:[{...cart[0],nano:'1'}]}))[0],409);
 assert.equal((await call({initData:'seller'}))[0],409);
 available=1;assert.equal((await call({}))[0],409);
 available=2;locked=true;assert.match((await call({}))[1].error,/cooldown/);
 assert.deepEqual(operations,[]);
 locked=false;
 assert.equal((await call({uid:2}))[1].result,'ok');
 assert.deepEqual(seen,{person:1,items:cart});
 assert.deepEqual(operations,['rpc/tb_checkout']);
 delete process.env.TONBAY_BULK_BUY_ENABLED;
 admitted=false;
 assert.equal((await call({}))[0],403);
 assert.deepEqual(gifts.rarities({model:{rarity_per_mille:1},symbol:{rarity_per_mille:15},backdrop:{rarity_per_mille:7}}),
  {rarity:1,backdropRarity:7,symbolRarity:15});
 console.log('Marketplace API OK');
})();
