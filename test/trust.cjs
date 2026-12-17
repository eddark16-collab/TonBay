const assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');
const gifts=require('../lib/gifts'),ton=require('../lib/ton');
const ticket=randomUUID(),ops=[],sent=[];
let allowed=false,claimed=false,delivered=false;
delete process.env.GB_AUTO_PAYOUTS_ENABLED;
let source=null,hotBalance=400000000;
const treasury=ton.Address.parse(require('../lib/receiver')).toRawString();
const hot=ton.Address.parse(require('../lib/auto-payout-config').HOT_WALLET).toRawString();
ton.db=async(path,method,args)=>{
 ops.push({path,args});
 if(path==='rpc/tb_market_report')return {history:[{slug:'Book-1',buyer:9,seller:7,receipt:'private',nano:'100',at:'today'}]};
 if(path==='rpc/tb_claim_invite'){
   if(claimed||args.ticket_id!==ticket)return false;
   claimed=true;return true;
 }
 if(path.startsWith('tb_invite_post?')){
   if(args.state==='permission')claimed=false;
   if(args.state==='posted')delivered=true;
   return [];
 }
 if(path==='gb_auto_payout_config?singleton=eq.true')return [{source_raw:source,enabled:false}];
 if(path==='rpc/tb_take_reserve_token')return args.ticket===ticket;
 if(path==='rpc/tonbay_topup_state')return {receiver:require('../lib/receiver')};
 if(path==='rpc/tb_record_reserves')return 'covered';
 if(path==='rpc/tb_notifications')return {unread:0,items:[]};
 throw Error('Unexpected DB method');
};
gifts.telegram=async (method,args)=>{
 if(method==='getMe')return {username:'TestBot',id:9};
 if(method==='getChat')return {type:'channel',username:'tonbaynews',id:-123};
 if(method==='getChatMember')return {status:'administrator',can_post_messages:allowed};
 if(method==='sendMessage'){sent.push(args);return {message_id:72}}
 throw Error('Unexpected Telegram method');
};
require.cache[require.resolve('../lib/telegram')].exports=x=>x==='member'?{id:12}:null;
global.fetch=async url=>{
 const address=decodeURIComponent(url.split('/').pop());
 assert([treasury,hot].includes(address));
 return {ok:true,json:async()=>({address,balance:address===treasury?900000000:hotBalance})};
};
const api=require('../api/gifts');
const call=async(body,query)=>{
 const res={code:200,setHeader(){},status(s){this.code=s;return this},end(){return [this.code]},json(data){return [this.code,data]}};
 return api({method:query?'GET':'POST',body:{action:'trust',initData:'member',...body},query},res);
};
(async()=>{
 for(const op of ['verify','review','revoke','post'])assert.equal((await call({op,person:8176178257}))[0],403);
 assert.equal((await call({op:'inbox',initData:''}))[0],401);
 assert.equal((await call({op:'seen',through:'7',person:34}))[0],200);
 assert.deepEqual(ops.at(-1).args,{person:12,through_id:'7'});
 assert.equal((await call({op:'deliverBook',action:'club',round:randomUUID()}))[0],403);
 assert.equal((await call({action:'reserveTick',ticket:randomUUID()}))[0],401);
 assert.equal((await call({action:'reserveTick',ticket,wallet_nano:'0'}))[0],200);
 assert.deepEqual(ops.at(-1).args,{wallet_nano:'900000000'});
 process.env.GB_AUTO_PAYOUTS_ENABLED='false';
 for(const [sourceRaw,hotNano,total] of [[null,400000000,'900000000'],[hot,400000000,'1300000000'],[hot,null,null],[treasury,400000000,null]]){
   source=sourceRaw;hotBalance=hotNano;
   assert.equal((await call({action:'reserveTick',ticket}))[0],200);
   assert.deepEqual(ops.at(-1).args,{wallet_nano:total});
 }
 delete process.env.GB_AUTO_PAYOUTS_ENABLED;
 const report=(await call({},{report:'sales',page:'0'}))[1];
 assert.deepEqual(report.history,[{slug:'Book-1',nano:'100',at:'today'}]);
 assert.equal((await call({},{report:'sales',page:'-1'}))[0],400);
 const payload={action:'inviteOnce',ticket,chat_id:100,text:'untrusted'};
 assert.equal((await call({...payload,ticket:randomUUID()}))[0],409);
 const denied=(await call(payload))[1];
 assert.equal(denied.state,'permission');assert.equal(denied.bot,'TestBot');assert.equal(denied.reason,'needs_post_right');
 assert.equal(sent.length,0);
 allowed=true;
 assert.equal((await call(payload))[1].state,'posted');
 assert.equal(delivered,true);
 assert.equal((await call(payload))[0],409);
 assert.equal(sent.length,1);
 assert.equal(sent[0].chat_id,-123);
 assert.match(sent[0].text,/https:\/\/t.me\/TestBot\?startapp=beta$/);
 assert.ok(!sent[0].text.includes('untrusted'));
 assert.match(sent[0].text,/^Join the GemBay closed beta/);
 assert.match(sent[0].text,/20 people/);
 assert.match(sent[0].text,/No TON deposit is required/);
 assert.match(sent[0].text,/Request a place/);
 console.log('Verified route permissions, privacy, invite destination and deduplication');
})();
