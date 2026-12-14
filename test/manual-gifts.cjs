const assert=require('node:assert/strict');
const ton=require('../lib/ton');
let credits=0, view=true;
const user={id:8176178257,username:'TONBAYGifts'};
const item={type:'unique',owned_gift_id:'receipt',gift:{name:'Star-42',model:{name:'Ice',rarity_per_mille:17,sticker:{is_animated:true,file_id:'abc',thumbnail:{file_id:'def'}}}},sender_user:{id:123}};
ton.db=async(path,method,body)=>{
 if(path==='tonbay_gifts'){
   assert.equal(body.owner_id,123);
   assert.equal(body.traits.model,'Ice');assert.equal(body.traits.rarity,17);assert.equal(body.thumb,'def');assert.equal(body.animation,'abc');credits++;
   return [];
 }
 return [{id:'connection'}];
};
global.fetch=async url=>{
 const method=url.split('/').pop();
 assert.ok(['getBusinessConnection','getBusinessAccountGifts'].includes(method));
 const result=method==='getBusinessConnection'?
  {id:'connection',user,is_enabled:true,rights:{can_view_gifts_and_stars:view}}:{gifts:[item]};
 return {ok:true,json:async()=>({ok:true,result})};
};
const {receive,custody}=require('../lib/gifts');
(async()=>{
 const message={business_connection_id:'connection',from:{id:123},chat:{type:'private',id:123},unique_gift:{...item,origin:'transfer'}};
 await receive(message);
 item.sender_user.id=999;
 await receive(message);
 assert.equal(credits,1);
 user.id++;
 await assert.rejects(custody);
 user.id--;
 view=false;
 await assert.rejects(custody);
 console.log('Gift receipts OK');
})();
