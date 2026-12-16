const assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');
const ton=require('../lib/ton'),gifts=require('../lib/gifts');
const admin=Number(gifts.account),me={id:987,username:'TestGemBayBot',has_main_web_app:true};
process.env.TELEGRAM_WEBHOOK_SECRET='isolated-test';
process.env.TELEGRAM_BOT_TOKEN='placeholder';
const calls=[],dbCalls=[],seen=new Set();
let canPost=false,photo=true,webhook={url:'https://tonbay.vercel.app/api/telegram-webhook',allowed_updates:['business_connection','business_message']};
const ticket=randomUUID(),draft=randomUUID();
let nextTicket=ticket;
let jobs=[];
ton.db=async(path,method,data)=>{
 dbCalls.push({path,data});
 if(path==='rpc/gb_seen'){if(seen.has(data.event_id))return false;seen.add(data.event_id);return true}
 if(path==='rpc/gb_take'){if(nextTicket!==data.token_id)return false;nextTicket=null;return true}
 if(path==='rpc/gb_preferences')return {news:data.op==='subscribe',alerts:false};
 if(path==='rpc/gb_admin'){
  assert.equal(data.actor,admin);
  if(data.op==='draft')return {count:5,draft};
  if(data.op==='confirm')return {queued:5};
  return {stats:{sales:1,daySales:1,dayVolume:'333000000',volume:'333000000',listed:0},users:6,payouts:2,gifts:1,giveaway:{prize:null},channel:{enabled:true}};
 }
 if(path==='rpc/gb_outgoing')return jobs.splice(0);
 if(path.startsWith('gb_subscriptions?'))return data||[];
 if(path.startsWith('gb_channel?')||path.startsWith('gb_queue?'))return [];
 throw Error('Unexpected database operation');
};
gifts.telegram=async(method,body)=>{
 calls.push({method,body});
 if(method==='getMe')return me;
 if(method==='getChat')return {id:-300,type:'channel',username:'tonbaynews'};
 if(method==='getChatMember')return {status:'administrator',can_post_messages:canPost};
 if(method==='getWebhookInfo')return webhook;
 if(method==='setWebhook'){assert.equal(body.drop_pending_updates,false);webhook=body;return true}
 if(['setMyCommands','setChatMenuButton','answerCallbackQuery'].includes(method))return true;
 if(method==='sendPhoto'&&!photo)throw Error('Image unavailable');
 if(['sendPhoto','sendMessage'].includes(method))return {message_id:91};
 throw Error('Unexpected Telegram operation');
};
const route=require('../api/telegram-webhook'),config=require('../api/register-webhook');
const bot=require('../lib/bot'),worker=require('../lib/bot-jobs');
const call=async (api,body,valid=true)=>{
 const res={code:200,setHeader(){},status(code){this.code=code;return this},json(data){return [this.code,data]}};
 return api({method:'POST',body,headers:{'x-telegram-bot-api-secret-token':valid?'isolated-test':'wrong'}},res);
};
let seq=1;
const msg=(text,id=70,type='private')=>({update_id:seq++,message:{chat:{id,type},from:{id},text}});
const event=(data,id=70)=>({update_id:seq++,callback_query:{id:String(seq),data,from:{id},message:{chat:{id,type:'private'}}}});
const last=()=>calls.at(-1);
(async()=>{
 assert.equal((await call(config,{job:'configure'}))[0],401);
 assert.equal((await call(config,{job:'configure',ticket}))[0],200);
 assert.equal((await call(config,{job:'configure',ticket}))[0],401);
 for(const type of ['business_connection','business_message','message','callback_query','my_chat_member'])assert.ok(webhook.allowed_updates.includes(type));
 const scoped=calls.filter(c=>c.method==='setMyCommands');
 assert.equal(scoped.length,2);
 assert.ok(!scoped[0].body.commands.find(x=>x.command==='broadcast'));
 assert.equal(scoped[1].body.scope.chat_id,admin);
 assert.equal((await call(route,msg('/start'),false))[0],401);
 const prev=calls.length;
 await call(route,msg('/stats',admin,'group'));
 assert.equal(calls.length,prev);
 const start=msg('/start');
 await call(route,start);
 assert.equal(last().method,'sendPhoto');assert.equal(last().body.chat_id,70);
 const buttons=last().body.reply_markup.inline_keyboard.flat();
 for(const page of ['market','storage','invite','balance','giveaway','help'])assert.ok(buttons.some(b=>b.url==='https://t.me/TestGemBayBot?startapp='+page));
 const first=calls.length;
 await call(route,start);
 assert.equal(calls.length,first);
 photo=false;
 await call(route,msg('/start@TestGemBayBot'));
 assert.equal(last().method,'sendMessage');
 photo=true;
 for(const op of ['stats','users','withdrawals','broadcast','channel']){
  const n=dbCalls.filter(c=>c.path==='rpc/gb_admin').length;
  await call(route,msg('/'+op));
  assert.equal(dbCalls.filter(c=>c.path==='rpc/gb_admin').length,n);
  assert.match(last().body.text,/administrator/);
 }
 await call(route,msg('/stats',admin));
 assert.match(last().body.text,/0.333 TON/);
 await call(route,msg('/giveaway',admin));assert.match(last().body.text,/No giveaway/);
 await call(route,msg('/withdrawals',admin));assert.match(last().body.text,/2 TON requests/);
 await call(route,msg('/broadcast Hello world',admin));assert.match(last().body.text,/Preview/);
 await call(route,event('confirm:'+draft));
 assert.equal(dbCalls.filter(c=>c.data?.op==='confirm').length,0);
 await call(route,event('confirm:'+draft,admin));assert.match(last().body.text,/Queued for 5/);
 await call(route,event('subscribe'));assert.match(last().body.text,/News · On/);
 await call(route,msg('/stop'));assert.match(last().body.text,/News · Off/);
 await bot.giftReceipt(77,'TimelessBook-66007',2000000000);
 assert.equal(last().method,'sendPhoto');assert.match(last().body.caption,/cooldown/);
 await bot.notify({recipient:10,body:'Sold Test-15 · received 0.1 TON'});
 assert.ok(last().body.reply_markup.inline_keyboard[0][0].url.endsWith('=storage'));
 const item={id:randomUUID(),recipient:0,kind:'sale',content:{slug:'Book-70',price:'50000000'}};
 jobs=[item];assert.equal((await worker.dispatch()).sent,0);
 canPost=true;
 jobs=[item];assert.equal((await worker.dispatch()).sent,1);
 assert.equal(last().body.chat_id,-300);
 assert.match(last().body.text,/0.05 TON/);
 jobs=[{id:randomUUID(),recipient:70,kind:'broadcast',text:'Unexpected'}];
 assert.equal((await worker.dispatch()).sent,0);
 assert.equal((await worker.dispatch()).sent,0);
 console.log('Telegram commands, membership, opt-in, authorization, image fallback and protected configuration passed');
})().catch(e=>{console.error(e.stack?.slice(0,650));process.exitCode=1});
