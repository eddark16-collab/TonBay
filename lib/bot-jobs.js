const {db}=require('./ton');
const {telegram,account}=require('./gifts');
const {identity,commands,send,markup,go,callback,production,channelAccess,setAccess,ton,utc}=require('./bot');
const webhook=production+'/api/telegram-webhook';
const updates=['business_connection','business_message','message','callback_query','my_chat_member'];
async function configure(){
 const secret=process.env.TELEGRAM_WEBHOOK_SECRET;
 if(!secret||!process.env.TELEGRAM_BOT_TOKEN)throw Error('Bot settings unavailable');
 const [me,current]=await Promise.all([identity(true),telegram('getWebhookInfo',{})]);
 if(current.url&&current.url!==webhook)throw Error('Different webhook configured');
 const allowed_updates=Array.isArray(current.allowed_updates)&&current.allowed_updates.length===0?[]:
  [...new Set([...(current.allowed_updates||[]),...updates])];
 await telegram('setWebhook',{url:webhook,secret_token:secret,allowed_updates,drop_pending_updates:false});
 const adminScope={type:'chat',chat_id:Number(account)};
 const [privateMenu,adminMenu,menuButton,channel,latest]=await Promise.all([
   telegram('setMyCommands',{commands:commands(false),scope:{type:'all_private_chats'}}).catch(()=>false),
   telegram('setMyCommands',{commands:commands(true),scope:adminScope}).catch(()=>false),
   telegram('setChatMenuButton',{menu_button:{type:'web_app',text:'GemBay',web_app:{url:production+'/'}}}).catch(()=>false),
   channelAccess(),telegram('getWebhookInfo',{})
 ]);
 await setAccess(!!channel);
 const ok=latest.url===webhook&&(!latest.allowed_updates?.length||updates.every(x=>latest.allowed_updates.includes(x)));
 return {ok,bot:me.username,mainApp:!!me.has_main_web_app,privateMenu,adminMenu,menuButton,channel:!!channel,updates:latest.allowed_updates||[]};
}
function publicMessage(row){
 const c=row.content;
 switch(row.kind){
  case 'listing':return ['New listing · '+c.slug+'\n'+ton(c.price)+' on GemBay','sale_'+row.ref,'View listing'];
  case 'sale':return ['Sold · '+c.slug+'\n'+ton(c.price)+' on GemBay','sales','Sales history'];
  case 'giveaway':return ['GemBay giveaway · '+c.prize+'\nFree entry for approved beta testers. Closes '+utc(c.closing)+'.','giveaway','Open giveaway'];
  case 'day':return ['GemBay · '+row.ref+' UTC\n'+c.sales+(c.sales===1?' sale':' sales')+' · '+ton(c.volume)+' traded','sales','Sales history'];
  default:throw Error('Unsupported announcement');
 }
}
function giftCaption(kind,content,traits={}){
 const title=kind==='sale'?'✅ Sold':'💎 New listing';
 const slug=content.slug.replace(/-(\d+)$/,' #$1').replace(/([a-z])([A-Z])/g,'$1 $2');
 const model=String(traits?.model||'').replace(/[\r\n]/g,' ').slice(0,80);
 const rarity=Number.isInteger(traits?.rarity)&&traits.rarity>0&&traits.rarity<=1000?' · '+traits.rarity/10+'%':'';
 return [title+' · GemBay',slug+' · '+ton(content.price),model&&model+rarity].filter(Boolean).join('\n');
}
async function post(row,me,target){
 const [text,page,label]=publicMessage(row);
 const buttons=markup([go(me,page,label)]);
 if(!['listing','sale'].includes(row.kind)){
   await send(target,text,buttons);return 'sent';
 }
 const {slug,price}=row.content;
 if(!/^[A-Za-z0-9_]{1,100}-\d{1,15}$/.test(slug))return 'cancelled';
 const [gift]=await db('tonbay_gifts?slug=eq.'+slug+'&select=traits,offer,price,delivery,owner_id');
 if(row.kind==='listing'){
   if(!gift||gift.delivery!=='stored'||gift.offer!==row.ref||String(gift.price)!==String(price))return 'cancelled';
   const [lock]=await db('gb_shields?uid=eq.'+gift.owner_id+'&select=until_at');
   if(lock&&Date.parse(lock.until_at)>Date.now())return 'cancelled';
 }
 const caption=giftCaption(row.kind,row.content,gift?.traits);
 try{
   await telegram('sendPhoto',{chat_id:target,photo:'https://nft.fragment.com/gift/'+slug.toLowerCase()+'.webp',caption,reply_markup:buttons});
 }catch(err){
   // Retry as text only on an explicit rejection. A timeout may have delivered.
   if(err.status!==400)throw err;
   await send(target,caption,buttons);
 }
 return 'sent';
}
async function deliver(row,me){
 let state='cancelled';
 try{
  if(row.kind==='broadcast'&&row.text&&Number.isSafeInteger(row.recipient)&&row.recipient>0){
    const [sub]=await db('gb_subscriptions?uid=eq.'+row.recipient+'&select=uid');
    if(sub){
      await send(row.recipient,'GemBay News\n\n'+row.text,markup([go(me,'market','Open GemBay')],[callback('Unsubscribe from news','unsubscribe')]));
      state='sent';
    }
  }else if(row.recipient===0){
    const target=await channelAccess();
    if(!target){await setAccess(false);state='failed'}
    else if(row.kind==='video'){
      await require('./channel-video').videoPost(row,me,target,db,telegram);
      state='sent';
    }else state=await post(row,me,target);
  }
 }catch{state='failed'}
 await db('gb_queue?id=eq.'+row.id+'&state=eq.sending','PATCH',{state});
 return state;
}
async function dispatch(){
 const me=await identity();
 const rows=await db('rpc/gb_outgoing','POST',{});
 const results=await Promise.allSettled(rows.map(row=>deliver(row,me)));
 return {ok:true,sent:results.filter(x=>x.value==='sent').length};
}
async function membership(change){
 if(change?.chat?.type!=='channel'||String(change.chat.username).toLowerCase()!=='tonbaynews')return;
 const me=await identity();
 if(change.new_chat_member?.user?.id!==me.id)return;
 await setAccess(!!await channelAccess());
}
module.exports={configure,dispatch,membership,publicMessage,giftCaption};
