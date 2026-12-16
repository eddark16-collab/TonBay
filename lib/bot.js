const {db}=require('./ton');
const {telegram,account}=require('./gifts');
const production='https://tonbay.vercel.app';
const news='@tonbaynews';
const validId=x=>Number.isSafeInteger(x)&&x>0;
const isAdmin=id=>String(id)===account;
const rpc=(name,data)=>db('rpc/'+name,'POST',data);
const link=(text,url)=>({text,url});
const callback=(text,callback_data)=>({text,callback_data});
const markup=(...rows)=>({inline_keyboard:rows});
const userCommands=[
 ['start','Open the GemBay menu'],['storage','My gifts'],['balance','TON balance and history'],
 ['giveaway','Giveaway and beta access'],['invite','Invite friends'],['notifications','Manage private alerts and news'],
 ['support','Help and support'],['stop','Turn off alerts and news']
];
const adminCommands=[
 ['stats','Platform activity'],['users','Members and applications'],['withdrawals','Review pending requests'],
 ['broadcast','Preview a message for subscribers'],['channel','Check GemBay News publishing']
];
const commands=admin=>(admin?[...userCommands,...adminCommands]:userCommands).map(([command,description])=>({command,description}));
let bot;
async function identity(refresh=false){
 if(!bot||refresh){
  const me=await telegram('getMe',{});
  if(!validId(me?.id)||!/^[a-z0-9_]{4,32}$/i.test(me.username))throw Error('Invalid bot identity');
  bot=me;
 }
 return bot;
}
const app=(me,page='market')=>'https://t.me/'+me.username+'?startapp='+page;
const go=(me,page,label)=>link(label,app(me,page));
function menu(me){
 return markup(
  [go(me,'market','Open Marketplace')],
  [go(me,'storage','My Storage'),go(me,'balance','My Balance')],
  [go(me,'giveaway','Giveaway'),go(me,'invite','Invite Friends')],
  [link('GemBay News','https://t.me/tonbaynews'),link('Support','https://t.me/GemBaySbot')],
  [callback('Notification settings','prefs')]
 );
}
const send=(chat_id,text,reply_markup)=>telegram('sendMessage',{chat_id,text,reply_markup,link_preview_options:{is_disabled:true}});
async function photoOrText(id,photo,caption,buttons,sticker){
 try{return await telegram('sendPhoto',{chat_id:id,photo,caption,reply_markup:buttons})}
 catch{
   if(sticker)await telegram('sendSticker',{chat_id:id,sticker}).catch(()=>{});
   return send(id,caption,buttons);
 }
}
async function start(id,me){
 if(isAdmin(id)){
  // A private chat scope can only be registered once the operator has started this bot.
  await telegram('setMyCommands',{commands:commands(true),scope:{type:'chat',chat_id:id}}).catch(()=>{});
 }
 const title='Welcome to GemBay\n\nDiscover, collect and trade Telegram gifts with TON. Open the marketplace to explore, or check your gifts in Storage.\n\nStandard seller fee 2%. External withdrawals are reviewed manually.';
 return photoOrText(id,production+'/gembay-welcome.png',title,menu(me));
}
async function giftReceipt(id,slug,lockedUntil,sticker){
 const text='Gift received · '+slug+'\n\nYour collectible is in GemBay Storage. '+
    (lockedUntil?'Telegram transfer cooldown until '+utc(lockedUntil*1000)+'.':'Check Storage for transfer eligibility.');
 const me=await identity();
 return photoOrText(id,'https://nft.fragment.com/gift/'+slug.toLowerCase()+'.webp',text,
   markup([go(me,'storage','My Storage'),link('View gift','https://t.me/nft/'+slug)]),sticker);
}
function utc(at){return new Date(at).toISOString().slice(0,16).replace('T',' ')+' UTC'}
function ton(nano){
 const s=BigInt(nano).toString().padStart(10,'0');
 return s.slice(0,-9)+'.'.concat(s.slice(-9)).replace(/0+$/,'').replace(/\.$/,'')+' TON';
}
async function preferences(id,op){
 const state=await rpc('gb_preferences',{person:id,op});
 return send(id,'Notifications\n\nAccount alerts cover purchases, sales, offers, gift availability and payments. News includes announcements from the GemBay team. You can use /stop at any time.\n\nAccount alerts · '+(state.alerts?'On':'Off')+'\nNews · '+(state.news?'On':'Off'),
  markup([callback(state.alerts?'Disable account alerts':'Enable account alerts',state.alerts?'alerts_off':'alerts_on')],
  [callback(state.news?'Unsubscribe from news':'Subscribe to news',state.news?'unsubscribe':'subscribe')]));
}
const admin=(actor,op,params={})=>rpc('gb_admin',{actor,op,...params});
async function channelAccess(){
 const me=await identity();
 let chat,access;
 try{
  chat=await telegram('getChat',{chat_id:news});
  if(chat?.type!=='channel'||'@'+String(chat.username).toLowerCase()!==news||!Number.isSafeInteger(chat.id))return null;
  access=await telegram('getChatMember',{chat_id:chat.id,user_id:me.id});
 }catch{return null}
 return access.status==='administrator'&&access.can_post_messages===true?chat.id:null;
}
async function setAccess(can_post){
 await db('gb_channel?singleton=eq.true','PATCH',{can_post,checked:new Date().toISOString()});
}
async function channelPanel(id,me,op){
 const allowed=!!await channelAccess();
 await setAccess(allowed);
 const data=await admin(id,op);
 const enabled=data.channel.enabled;
 return send(id,'GemBay News · @tonbaynews\n\nAutomatic posts · '+(enabled?'On':'Off')+'\nPost Messages permission · '+(allowed?'Confirmed':'Not confirmed')+
  '\n\nNew listings, completed sales, giveaways and daily volume on trading days.',
  markup([callback(enabled?'Pause channel posts':'Enable channel posts',enabled?'channel_off':'channel_on')],
   [allowed?link('Open channel','https://t.me/tonbaynews'):link('Add bot to channel','https://t.me/'+me.username+'?startchannel&admin=post_messages')]));
}
async function adminMessage(id,me,op,content=''){
 if(!isAdmin(id))return send(id,'This command is available to the GemBay administrator only.');
 if(op.startsWith('channel'))return channelPanel(id,me,op);
 if(op==='broadcast'){
  if(!content||content.length>3000)return send(id,'Use /broadcast followed by your message (1–3000 characters). You will see a preview first.');
  const data=await admin(id,'draft',{content_text:content});
  return send(id,'Preview · '+data.count+' news subscribers\nConfirm within 15 minutes.\n\nGemBay News\n\n'+content,
   markup([callback('Send to subscribers','confirm:'+data.draft),callback('Cancel','cancel:'+data.draft)]));
 }
 const d=await admin(id,'overview'),s=d.stats;
 if(op==='stats')return send(id,'GemBay · Statistics\n\n'+s.listed+' active listings\n'+s.sales+' sales · '+ton(s.volume)+' total\n'+s.daySales+' sales · '+ton(s.dayVolume)+' in 24h\n'+d.users+' registered users',
  markup([go(me,'admin','Admin panel')]));
 if(op==='users')return send(id,'GemBay · Users\n\n'+d.users+' registered\n'+d.testers+' testers · '+d.pending+' applications\n'+d.subscribers+' news subscribers',
  markup([go(me,'admin_users','View users'),go(me,'admin_beta','Beta requests')]));
 if(op==='withdrawals')return send(id,'GemBay · Withdrawals\n\n'+d.payouts+' TON requests\n'+d.gifts+' gift requests\n\nReview and confirm in the admin panel.',
  markup([go(me,'admin_payouts','TON requests'),go(me,'storage','Gift requests')]));
 const g=d.giveaway;
 return send(id,'GemBay · Giveaway\n\n'+(g.prize?g.prize+'\n'+g.entries+' entries · '+(g.drawn?'Draw complete':'Deadline '+utc(g.closing)):'No giveaway has been started.'),
  markup([go(me,'admin_giveaway','Manage giveaway'),go(me,'giveaway','Open Club')]));
}
async function handle(update){
 const cb=update.callback_query;
 const message=cb?cb.message:update.message;
 const sender=cb?cb.from:message?.from;
 if(!validId(sender?.id)||sender.is_bot||message?.chat?.type!=='private'||message.chat.id!==sender.id||
   message.business_connection_id||!Number.isSafeInteger(update.update_id))return;
 const id=sender.id;
 const command=!cb&&typeof message.text==='string'?message.text.match(/^\/([a-z_]+)(?:@([a-zA-Z0-9_]+))?(?:\s+([\s\S]*))?$/i):null;
 if(!cb&&!command)return;
 if(!await rpc('gb_seen',{event_id:update.update_id}))return;
 if(cb)await telegram('answerCallbackQuery',{callback_query_id:cb.id}).catch(()=>{});
 const me=await identity();
 if(command?.[2]&&command[2].toLowerCase()!==me.username.toLowerCase())return;
 if(cb){
   const key=cb.data;
   if(['prefs','alerts_on','alerts_off','subscribe','unsubscribe'].includes(key))return preferences(id,key);
   if(!isAdmin(id))return;
   if(['channel_on','channel_off'].includes(key))return adminMessage(id,me,key);
   const decision=typeof key==='string'&&key.match(/^(confirm|cancel):([a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12})$/);
   if(!decision)return;
   const result=await admin(id,decision[1],{draft:decision[2]});
   return send(id,result.expired?'This preview has expired or was already handled.':result.cancelled?'Broadcast cancelled.':'Queued for '+result.queued+' news subscribers.');
 }
 const op=command[1].toLowerCase(),content=(command[3]||'').trim();
 if(op==='start'||op==='menu')return start(id,me);
 if(op==='notifications'||op==='stop')return preferences(id,op);
 if(adminCommands.some(c=>c[0]===op)||(isAdmin(id)&&op==='giveaway'))return adminMessage(id,me,op,content);
 if(op==='support')return send(id,'GemBay Support',markup([link('Open Support Center','https://t.me/GemBaySbot')]));
 const target=({storage:['storage','My Storage'],balance:['balance','My Balance'],invite:['invite','Invite Friends'],
   giveaway:['giveaway','Giveaway and beta access'],support:['help','Help and support'],help:['help','Help and support']})[op];
 if(Array.isArray(target))return send(id,target[1],markup([go(me,target[0],'Open in GemBay')]));
 return send(id,'Use /start to open the GemBay menu.');
}
async function notify(row){
 const msg=row.body;
 const route=/^Deposit |^Withdrawal |^Referral reward/.test(msg)?['balance','Balance & history']:
   /^New offer|offer (declined|closed)/i.test(msg)?['offers','View offers']:
   /^Price alert/.test(msg)?['market','Marketplace']:
   /^(Purchased|Sold|Swap complete)|Transfer unlocked| · (requested|delivered|approved|stored)$/.test(msg)?['storage','My Storage']:null;
 if(!route)return telegram('sendMessage',{chat_id:row.recipient,text:'GemBay · '+msg});
 const me=await identity();
 return send(row.recipient,'GemBay · '+msg,markup([go(me,...route)]));
}
module.exports={ton,utc,commands,identity,handle,notify,send,markup,go,callback,channelAccess,setAccess,giftReceipt,production};
