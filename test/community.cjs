const assert=require('node:assert/strict');
const ton=require('../lib/ton');
const gifts=require('../lib/gifts');
const code='12ab34cd-1234-abcd-9876-0123456789ab';
const delivered=[];
let registered,done;
ton.db=async(path,method,data)=>{
 if(path==='rpc/tb_join'){registered=data;return true}
 if(path==='rpc/tb_hub')return {code};
 if(path==='rpc/tb_fee_bps')return 200;
 if(path.startsWith('tonbay_trades?'))return [];
 if(path==='rpc/tb_batch')return done?[]:[{id:code,body:'test',recipient:12}];
 if(path==='tb_alerts?id=eq.'+code){done=!!data.sent;return []}
 throw Error('Unexpected operation');
};
gifts.telegram=async(method,data)=>{
 if(method==='getMe')return {username:'TestBot'};
 assert.equal(method,'sendMessage');
 delivered.push(data);
};
const {community,flush}=require('../lib/community');
(async()=>{
 const hub=await community({action:'hub',initData:'start_param=ref_'+code},12,{json:d=>d});
 assert.deepEqual(registered,{person:12,invitation:code});
 assert.equal(hub.feeBps,200);assert.equal(hub.volume,'0');
 assert.equal(hub.link,'https://t.me/TestBot?startapp=ref_'+code);
 await flush();await flush();
 assert.deepEqual(delivered,[{chat_id:12,text:'GemBay · test'}]);
 console.log('Invitations and alerts OK');
})();
