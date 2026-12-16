const crypto=require('node:crypto');
const {db}=require('../lib/ton');
const {change,thread}=require('../lib/support');
const categories={ton:'TON Deposit / Withdrawal',gift:'Missing Gift',trade:'Purchase / Sale Issue',security:'Account & Security',bug:'Report a Bug'};
const validId=x=>Number.isSafeInteger(x)&&x>0;
const uuid=/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
const admin=id=>String(id)===process.env.GEMBAY_SUPPORT_ADMIN_ID;
function secure(a,b){if(typeof a!=='string'||typeof b!=='string'||!b)return false;const x=Buffer.from(a),y=Buffer.from(b);return x.length===y.length&&crypto.timingSafeEqual(x,y)}
async function bot(method,body){
 const token=process.env.GEMBAY_SUPPORT_BOT_TOKEN;
 if(!token)throw Error('Support not configured');
 const r=await fetch('https://api.telegram.org/bot'+token+'/'+method,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(6000)});
 const d=await r.json();if(!r.ok||!d.ok)throw Error('Telegram unavailable');return d.result;
}
const send=(chat_id,text,reply_markup)=>bot('sendMessage',{chat_id,text,reply_markup,link_preview_options:{is_disabled:true},protect_content:true});
const menu={inline_keyboard:[...Object.entries(categories).map(([k,text])=>[{text,callback_data:'new:'+k}]),[{text:'My Support Tickets',callback_data:'mine'}]]};
const home=id=>send(id,'Welcome to GemBay Support. Choose a category. Never share wallet recovery phrases, passwords or login codes. Tickets are reviewed by support staff.',menu);
const keyboard=rows=>({inline_keyboard:rows});
const btn=(text,callback_data)=>({text,callback_data});
const adminMenu=keyboard([[btn('📥 Open Tickets','a:list:open')],[btn('💬 Answered Tickets','a:list:answered'),btn('✅ Closed Tickets','a:list:closed')],[btn('📊 Support Statistics','a:stats')],[btn('Customer Menu','a:customer')]]);
const adminHome=id=>send(id,'GemBay Support · Admin\nManage customer requests below.',adminMenu);
const actions=t=>keyboard([...(t.status==='closed'?[]:[[btn('Reply','a:reply:'+t.id),btn('Close Ticket','a:confirm:'+t.id)]]),[btn('Admin Menu','a:home')]]);
async function listTickets(id,status,offset=0){
 const rows=await db('gb_support_tickets?status=eq.'+status+'&select=id,uid,category,body,status&order=priority_rank.desc,unread.desc,updated.desc,id.desc&limit=6&offset='+offset);
 const shown=rows.slice(0,5);
 const buttons=shown.map(t=>[btn(categories[t.category]+' · '+String(t.body||'Screenshot').replace(/\s+/g,' ').slice(0,35),'a:view:'+t.id)]);
 const pages=[];if(offset>0)pages.push(btn('Previous','a:list:'+status+':'+Math.max(0,offset-5)));if(rows.length>5)pages.push(btn('Next','a:list:'+status+':'+(offset+5)));if(pages.length)buttons.push(pages);
 buttons.push([btn('Admin Menu','a:home')]);
 return send(id,status.toUpperCase()+' TICKETS\n\n'+(shown.length?shown.map((t,i)=>(offset+i+1)+'. '+categories[t.category]+' · User '+t.uid+'\n'+(t.body||'[Screenshot]').slice(0,240)).join('\n\n'):'No tickets.'),keyboard(buttons));
}
async function showTicket(id,t,markRead=true){
 const history=await thread(id,t.id,true,null,markRead);

 await send(id,'GemBay Support · '+categories[t.category]+'\nStatus: '+t.status+'\nTelegram user ID: '+t.uid+'\nTicket: '+t.id+'\n\n'+(t.body||'[Screenshot attached]'),actions(t));
 if(t.photo){try{await bot('sendPhoto',{chat_id:id,photo:t.photo,protect_content:true})}catch{await send(id,'Screenshot could not be loaded.')}}
 if(history?.messages.length>1)await send(id,history.messages.slice(-4).map(m=>m.sender+' · '+m.body.slice(0,840)).join('\n\n')+'\n\nFull history is available in the Support Inbox.');

}
async function replyTicket(id,t,answer,event){
 if(!answer||answer.length>3000||t.status==='closed')return send(id,'Reply must contain 1–3000 characters and ticket must not be closed.',adminMenu);
 const result=await change(id,t.id,'reply',answer,'tg:'+event);
 if(result.duplicate)return;
 if(result.error)return send(id,result.error,adminMenu);
 try{await send(t.uid,'GemBay Support · '+t.id+'\n\n'+answer);return send(id,'Reply saved and sent.',adminMenu)}catch{return send(id,'Reply saved. Telegram delivery not confirmed. User can view it in My Support Tickets.',adminMenu)}
}
async function adminCallback(id,k){
 if(!admin(id))return;
 if(k==='a:home')return adminHome(id);
 if(k==='a:customer')return home(id);
 if(k==='a:stats'){
 const statuses=['open','answered','closed'];
 const counts=await Promise.all(statuses.map(async status=>{const rows=await db('gb_support_tickets?status=eq.'+status+'&select=id&limit=1000');return rows.length===1000?'1000+':String(rows.length)}));
 return send(id,'Support Statistics\n\n'+statuses.map((status,i)=>status+': '+counts[i]).join('\n'),adminMenu);
 }
 const list=k.match(/^a:list:(open|answered|closed)(?::(\d{1,5}))?$/);
 if(list)return listTickets(id,list[1],Number(list[2]||0));
 const act=k.match(/^a:(view|reply|confirm|close):(.+)$/);
 if(!act||!uuid.test(act[2]))return;
 const [t]=await db('gb_support_tickets?id=eq.'+act[2]+'&limit=1');if(!t)return send(id,'Ticket not found.',adminMenu);
 if(act[1]==='view')return showTicket(id,t);
 if(act[1]==='reply'){
 if(t.status==='closed')return send(id,'Ticket is closed.',adminMenu);
 return bot('sendMessage',{chat_id:id,text:'Reply to ticket '+t.id+'\nType your answer as a reply to THIS message. Use /cancel to exit.',reply_markup:{force_reply:true,input_field_placeholder:'Write your support reply'},protect_content:true});
 }
 if(act[1]==='confirm')return send(id,'Close this ticket?',keyboard([[btn('Confirm Close','a:close:'+t.id),btn('Back','a:view:'+t.id)]]));
 await change(id,t.id,'close');return send(id,'Ticket closed.',adminMenu);
}
async function handle(u){
 const c=u.callback_query,m=c?c.message:u.message,f=c?c.from:m?.from;
 if(!validId(f?.id)||f.is_bot||m?.chat?.type!=='private'||m.chat.id!==f.id||m.business_connection_id||!Number.isSafeInteger(u.update_id))return;
 const id=f.id,txt=typeof m.text==='string'?m.text.trim():'';
 if(c){await bot('answerCallbackQuery',{callback_query_id:c.id}).catch(()=>{});const k=typeof c.data==='string'?c.data:'';
 if(k.startsWith('a:'))return adminCallback(id,k);
 if(k==='mine'){
   const rows=await db('gb_support_tickets?uid=eq.'+id+'&select=id,category,status&order=updated.desc&limit=8');
   return send(id,rows.length?'Choose a ticket. Full history is available in GemBay under Profile → My tickets.':'No tickets yet.',
     rows.length?keyboard([...rows.map(t=>[btn(categories[t.category]+' · '+t.status+' · '+t.id.slice(0,6),'ticket:'+t.id)]),[btn('Menu','home')]]):menu);
 }
 if(k==='home')return home(id);
 if(k.startsWith('ticket:')||k.startsWith('follow:')){
   const key=k.split(':')[1],d=await thread(id,key);
   if(!d)return send(id,'Ticket unavailable.',menu);
   if(k.startsWith('follow:')&&d.ticket.status!=='closed')
     return send(id,'Follow up on '+key+'\nReply with text only. Never send passwords or wallet secrets.',{force_reply:true});
   const keys=[[btn('My Support Tickets','mine')]];
   if(d.ticket.status!=='closed')keys.unshift([btn('Follow up','follow:'+key)]);
   return send(id,categories[d.ticket.category]+' · '+d.ticket.status+'\n'+key+'\n\n'+
     d.messages.slice(-4).map(m=>m.sender+' · '+m.body.slice(0,840)).join('\n\n'),keyboard(keys));
 }
 const cat=k.startsWith('new:')?k.slice(4):'';if(!Object.hasOwn(categories,cat))return;
 await db('gb_support_drafts?on_conflict=uid','POST',{uid:id,category:cat,expires:new Date(Date.now()+900000).toISOString()},'resolution=merge-duplicates,return=representation');
 return send(id,categories[cat]+'\nDescribe the issue in one message. Include a transaction reference or gift name/number if relevant. You may attach one screenshot with a caption. /cancel to cancel. Do not include secrets.');}
 if(txt==='/start'||txt.startsWith('/start ')||txt==='/menu'||txt==='/help')return admin(id)?adminHome(id):home(id);
 if(txt==='/cancel'){await db('gb_support_drafts?uid=eq.'+id,'DELETE');return admin(id)?adminHome(id):home(id)}
 if(txt==='/queue'&&admin(id))return listTickets(id,'open');
 const follow=m.reply_to_message?.from?.is_bot&&String(m.reply_to_message.text||'').match(/^Follow up on ([a-f0-9-]{36})\n/);
 if(follow&&uuid.test(follow[1])){
   const result=await change(id,follow[1],'followup',txt,'tg:'+u.update_id);
   if(result.error)return send(id,result.error,menu);
   if(!result.duplicate&&validId(Number(process.env.GEMBAY_SUPPORT_ADMIN_ID)))
    await send(Number(process.env.GEMBAY_SUPPORT_ADMIN_ID),'New follow-up · '+follow[1],keyboard([[btn('Open ticket','a:view:'+follow[1])]])).catch(()=>{});
   return send(id,'Follow-up saved.',menu);
 }
 if(admin(id)&&m.reply_to_message?.from?.is_bot){
 const prompt=String(m.reply_to_message.text||'').match(/^Reply to ticket ([a-f0-9-]{36})\nType your answer as a reply to THIS message\./i);
 if(prompt&&uuid.test(prompt[1])){
 const [t]=await db('gb_support_tickets?id=eq.'+prompt[1]+'&limit=1');if(!t)return send(id,'Ticket not found.',adminMenu);
 return replyTicket(id,t,txt,u.update_id);
 }}
 const cmd=txt.match(/^\/(ticket|reply|close)\s+(\S+)(?:\s+([\s\S]+))?$/);
 if(cmd){if(!admin(id)||!uuid.test(cmd[2]))return send(id,'Command unavailable.');const key=cmd[2];const rows=await db('gb_support_tickets?id=eq.'+key+'&limit=1');const t=rows[0];if(!t)return send(id,'Ticket not found.');
 if(cmd[1]==='ticket')return showTicket(id,t);
 if(cmd[1]==='close'){await change(id,key,'close');return send(id,'Ticket closed.')}
 return replyTicket(id,t,(cmd[3]||'').trim(),u.update_id);
 }
 if(txt.startsWith('/'))return home(id);
 const photo=Array.isArray(m.photo)?m.photo.at(-1)?.file_id:null;
 const body=(photo?String(m.caption||''):txt).trim();
 if((!body&&!photo)||body.length>3000||photo&&photo.length>512)return send(id,'Send a text message or a screenshot with a short caption.');
 const result=await db('rpc/gb_support_create','POST',{person:id,event:u.update_id,details:body,attachment:photo||null});
 if(result.error)return send(id,result.error,menu);
 if(!result.duplicate&&/^\d+$/.test(process.env.GEMBAY_SUPPORT_ADMIN_ID||'')){
 const operator=Number(process.env.GEMBAY_SUPPORT_ADMIN_ID);
 try{const [t]=await db('gb_support_tickets?id=eq.'+result.id+'&limit=1');if(t)await showTicket(operator,t,false)}catch{}
 }
 return send(id,'Ticket received: '+result.id+'\nCheck My Support Tickets for an answer.',menu);
}
async function configure(){
 const token=process.env.GEMBAY_SUPPORT_BOT_TOKEN,secret=process.env.GEMBAY_SUPPORT_WEBHOOK_SECRET;
 if(!token||!secret||token===process.env.TELEGRAM_BOT_TOKEN||secret===process.env.TELEGRAM_WEBHOOK_SECRET||!/^\d+$/.test(process.env.GEMBAY_SUPPORT_ADMIN_ID||''))throw Error('Invalid support configuration');
 const me=await bot('getMe',{});
 if(String(me.username).toLowerCase()!=='gembaysbot')throw Error('Unexpected bot identity');
 const url='https://tonbay.vercel.app/api/support-webhook';
 const current=await bot('getWebhookInfo',{});
 if(current.url&&current.url!==url)throw Error('Different support webhook configured');
 await bot('setWebhook',{url,secret_token:secret,allowed_updates:['message','callback_query'],drop_pending_updates:false});
 const commands=await bot('setMyCommands',{commands:[{command:'start',description:'Open GemBay Support'},{command:'menu',description:'Support categories'},{command:'cancel',description:'Cancel current request'}],scope:{type:'all_private_chats'}}).catch(()=>false);
 const latest=await bot('getWebhookInfo',{});
 return {ok:latest.url===url,bot:me.username,commands:!!commands,updates:latest.allowed_updates};
}
module.exports=async(req,res)=>{
 res.setHeader('Cache-Control','no-store');
 if(req.method!=='POST')return res.status(405).json({error:'POST only'});
 if(req.body?.job==='configure-support'){
 try{
  if(!uuid.test(String(req.body.ticket||''))||!await db('rpc/gb_take','POST',{job:'configure',token_id:req.body.ticket}))return res.status(401).json({error:'Unauthorized'});
  const result=await configure();return res.status(result.ok?200:502).json(result);
 }catch{return res.status(503).json({error:'Support setup unavailable'})}
 }
 if(!secure(req.headers['x-telegram-bot-api-secret-token'],process.env.GEMBAY_SUPPORT_WEBHOOK_SECRET)||!process.env.GEMBAY_SUPPORT_BOT_TOKEN||process.env.GEMBAY_SUPPORT_BOT_TOKEN===process.env.TELEGRAM_BOT_TOKEN)return res.status(401).json({error:'Unauthorized'});
 try{await handle(req.body||{});return res.json({ok:true})}catch{return res.status(503).json({error:'Support temporarily unavailable'})}
};
