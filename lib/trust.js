const {db,Address}=require('./ton');
const {telegram,account}=require('./gifts');
const {walletBalance,uuid}=require('./community');
const channel='@tonbaynews';
const announcement=`Join the GemBay closed beta

We're looking for 20 people to try buying and selling Telegram gifts. Applying is free. No TON deposit is required.

Open GemBay Club using the link below and tap “Request a place”.`;
const inviteText=bot=>announcement+'\n\nhttps://t.me/'+bot+'?startapp=beta';
const fail=(res,code,error)=>res.status(code).json({error});
const validPage=x=>Number.isInteger(x)&&x>=0&&x<=100000;

async function reserveTick(ticket,res){
 try{
  if(!uuid(ticket)||!await db('rpc/tb_take_reserve_token','POST',{ticket}))return res.status(401).end();
  const expected=require('./receiver');
  const ledger=await db('rpc/tonbay_topup_state','POST',{uid:0});
  const wallet_nano=ledger.receiver===expected ? await walletBalance(Address.parse(expected)) : null;
  await db('rpc/tb_record_reserves','POST',{wallet_nano});
  return res.json({ok:true});
 }catch{return fail(res,503,'Check unavailable.')}
}

async function postInvite(actor,ticket_id,res){
 if(String(actor)!==account&&!uuid(ticket_id))return res.status(401).end();
 let me,chat,access;
 const change=async(state,posted_id=null,reason=null)=>{
  await db('tb_invite_post?singleton=eq.true','PATCH',{state,posted_id,updated_at:new Date().toISOString()});
  return res.json({state,reason,bot:me?.username});
 };
 try{
  if(!await db('rpc/tb_claim_invite','POST',{actor,ticket_id}))
    return fail(res,409,'Invite already handled or unavailable.');
  try{
   me=await telegram('getMe',{});
   chat=await telegram('getChat',{chat_id:channel});
   if(!/^[A-Za-z0-9_]+$/.test(me.username)||chat.type!=='channel'||!Number.isSafeInteger(chat.id)||
       '@'+String(chat.username).toLowerCase()!==channel)return await change('unavailable');
   access=await telegram('getChatMember',{chat_id:chat.id,user_id:me.id});
  }catch{return await change(me?'permission':'unavailable',null,!me?'bot_lookup':!chat?'channel_lookup':'member_lookup')}
  if(access.status!=='administrator'||access.can_post_messages!==true)return await change('permission',null,access.status==='administrator'?'needs_post_right':'needs_admin');
  // Persist the attempt before sending. A timeout after delivery must never cause a duplicate.
  await db('tb_invite_post?singleton=eq.true','PATCH',{state:'sending',updated_at:new Date().toISOString()});
  let message;
  try{
   message=await telegram('sendMessage',{chat_id:chat.id,
    text:inviteText(me.username),link_preview_options:{is_disabled:true}});
  }catch{return await change('unknown')}
  if(!Number.isSafeInteger(message?.message_id))return await change('unknown');
  return await change('posted',message.message_id);
 }catch{return fail(res,503,'Check the channel before any further action.')}
}

async function trust(body,person,res){
 const {op,target}=body;
 const admin=String(person)===account;
 const rpc=(name,args)=>db('rpc/'+name,'POST',args);
 if(op==='report'&&validPage(body.page))return res.json(await rpc('tb_market_report',{page_no:body.page}));
 if(op==='inbox'||op==='seen'){
  if(op==='seen'&&(typeof body.through!=='string'||!/^\d{1,18}$/.test(body.through)))return fail(res,400,'Invalid notice.');
  return res.json(await rpc('tb_notifications',{person,through_id:op==='seen'?body.through:null}));
 }
 if(['review','verify','revoke','post'].includes(op)&&!admin)return fail(res,403,'Custodian only.');
 if(op==='post')return postInvite(person,null,res);
 if(['request','status','review','verify','revoke'].includes(op)){
  const decision=['verify','revoke'].includes(op);
  if(decision&&(typeof target!=='string'||!/^\d{1,16}$/.test(target)||!Number.isSafeInteger(Number(target))||Number(target)<=0))
    return fail(res,400,'Invalid account.');
  const result=await rpc('tb_seller',{person,op,subject_id:decision?target:null});
  if(result.error)return fail(res,409,result.error);
  if(op==='review'){
    const [checks,invite]=await Promise.all([
      db('tb_reserve_check?select=status,checked&singleton=eq.true'),
      db('tb_invite_post?select=state,posted_id&singleton=eq.true')
    ]);
    result.reserve=checks[0];result.invite=invite[0];
  }
  return res.json(result);
 }
 return fail(res,400,'Invalid selection.');
}
// One-time production correction. No recipient, message ID or text is accepted from the request.
async function translateInvite(ticket,res){
 if(!uuid(ticket))return res.status(401).end();
 const [row]=await db('tb_invite_post?singleton=eq.true&posted_id=eq.5&state=eq.posted&expires=gt.now&ticket=eq.'+ticket+'&select=posted_id','PATCH',{ticket:null,expires:null});
 if(row?.posted_id!==5)return res.status(401).end();
 const me=await telegram('getMe',{});
 const chat=await telegram('getChat',{chat_id:channel});
 if(me.username!=='GemBayApp'||chat.type!=='channel'||'@'+String(chat.username).toLowerCase()!==channel||!Number.isSafeInteger(chat.id))
    return fail(res,409,'Channel identity changed.');
 const text=inviteText(me.username);
 const edited=await telegram('editMessageText',{chat_id:chat.id,message_id:row.posted_id,text,link_preview_options:{is_disabled:true}});
 if(edited?.message_id!==row.posted_id||edited?.chat?.id!==chat.id||edited?.text!==text)
   return fail(res,502,'Check the published invitation.');
 return res.json({ok:true,channel,message:edited.message_id,text:edited.text});
}
module.exports={trust,reserveTick,postInvite,translateInvite};
