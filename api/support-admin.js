const verify=require('../lib/telegram');
const {db}=require('../lib/ton');
const {admin,uuid,change,thread}=require('../lib/support');
async function telegram(method,body){
 const token=process.env.GEMBAY_SUPPORT_BOT_TOKEN;
 if(!token||token===process.env.TELEGRAM_BOT_TOKEN)throw Error('Support unavailable');
 const r=await fetch('https://api.telegram.org/bot'+token+'/'+method,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(7000)});
 const j=await r.json();if(!r.ok||!j.ok)throw Error('Telegram unavailable');return j.result;
}
module.exports=async(req,res)=>{
 res.setHeader('Cache-Control','no-store');
 if(req.method!=='POST')return res.status(405).json({error:'POST only'});
 const b=req.body||{},user=verify(b.initData);
 if(!Number.isSafeInteger(user?.id)||user.id<=0)return res.status(401).json({error:'Reopen GemBay in Telegram.'});
 const who=user.id;
 const customer=['mine','thread','followup','new'].includes(b.action);
 if(!customer&&!admin(who))return res.status(403).json({error:'Support administrator only.'});
 const invalid=error=>res.status(400).json({error});
 const offset=Number.isInteger(b.offset)&&b.offset>=0&&b.offset<=100000?b.offset:0;
 try{
 if(b.action==='new'){
   const details=typeof b.body==='string'?b.body.trim():'';
   if(!details||details.length>3000||!uuid(b.requestId)||!['security','trade','ton','gift','bug'].includes(b.category))return invalid('Invalid ticket.');
   const result=await db('rpc/gb_support_open','POST',{person:who,topic:b.category,details,nonce:b.requestId});
   if(result.error)return res.status(409).json({error:result.error});
   if(!result.duplicate){
     const operator=Number(process.env.GEMBAY_SUPPORT_ADMIN_ID);
     if(admin(operator))await telegram('sendMessage',{chat_id:operator,text:'New GemBay ticket · '+b.category+' · '+result.id,
       protect_content:true,reply_markup:{inline_keyboard:[[{text:'Open ticket',callback_data:'a:view:'+result.id}]]}}).catch(()=>{});
   }
   return res.json({id:result.id});
 }
 if(b.action==='mine'){
   const rows=await db('gb_support_tickets?uid=eq.'+who+'&select=id,category,status,updated,body&order=updated.desc,id.desc&limit=21&offset='+offset);
   return res.json({tickets:rows.slice(0,20),more:rows.length>20});
 }
 if(b.action==='count'){
   const key=process.env.SUPABASE_SERVICE_ROLE_KEY;
   const response=await fetch(process.env.SUPABASE_URL+'/rest/v1/gb_support_tickets?status=eq.open&select=id',{method:'HEAD',headers:{apikey:key,Authorization:'Bearer '+key,Prefer:'count=exact'},signal:AbortSignal.timeout(8000)});
   const range=response.headers.get('content-range')||'';
   const total=range.match(/\/(\d+)$/);
   if(!response.ok||!total)throw Error('Count unavailable');
   return res.json({count:Number(total[1])});
 }
 if(b.action==='list'){
   const status=['open','answered','closed'].includes(b.status)?b.status:'open';
   const filter=['normal','high','urgent'].includes(b.priority)?'&priority=eq.'+b.priority:'';
   const uid=typeof b.search==='string'?b.search.trim():'';
   if(uid&&!/^\d{1,16}$/.test(uid)&&!uuid(uid))return invalid('Use a Telegram ID or ticket ID.');
   const search=uid?'&'+(uuid(uid)?'id':'uid')+'=eq.'+uid:'';
   const rows=await db('gb_support_tickets?status=eq.'+status+filter+search+'&select=id,uid,category,body,status,priority,unread,updated&order=priority_rank.desc,unread.desc,updated.desc,id.desc&limit=21&offset='+offset);
   return res.json({tickets:rows.slice(0,20),more:rows.length>20});
 }
 if(!uuid(b.id))return invalid('Invalid ticket');
 if(['view','thread'].includes(b.action)){
   if(b.before!=null&&(!Number.isSafeInteger(b.before)||b.before<1))return invalid('Invalid cursor');
   const result=await thread(who,b.id,!customer,b.before);
   return result?res.json(result):res.status(404).json({error:'Ticket unavailable.'});
 }
 if(['reply','close','priority','reopen','followup'].includes(b.action)){
   if(!Number.isSafeInteger(b.revision)||b.revision<0)return invalid('Refresh the conversation.');
   const writing=['reply','followup'].includes(b.action);
   const answer=typeof b.answer==='string'?b.answer.trim():'';
   if(writing&&(!answer||answer.length>3000||!uuid(b.requestId)))return invalid('Invalid message.');
   const key=writing?'app:'+who+':'+b.requestId:null;
   const result=await change(who,b.id,b.action,writing?answer:b.priority||null,key,b.revision);
   if(result.error)return res.status(409).json({error:result.error});
   if(result.duplicate||!writing)return res.json(result);
   const [ticket]=await db('gb_support_tickets?id=eq.'+b.id+'&select=uid');
   const recipient=customer?Number(process.env.GEMBAY_SUPPORT_ADMIN_ID):ticket.uid;
   let delivered=false;
   try{
     if(Number.isSafeInteger(recipient)&&recipient>0){
       await telegram('sendMessage',{chat_id:recipient,text:'GemBay Support · '+b.id+'\n\n'+answer,protect_content:true,link_preview_options:{is_disabled:true}});
       delivered=true;
     }
   }catch{}
   return res.json({...result,delivered});
 }
 if(b.action==='photo'){
 const [t]=await db('gb_support_tickets?id=eq.'+b.id+'&select=photo');
 if(!t)return res.status(404).json({error:'Ticket unavailable.'});
 if(!t.photo)return res.status(404).json({error:'No screenshot'});
 const file=await telegram('getFile',{file_id:t.photo});
 if(!/^[a-zA-Z0-9_./-]+$/.test(file.file_path||'')||file.file_path.includes('..')||file.file_size>5000000)return res.status(400).json({error:'Unsupported screenshot'});
 const r=await fetch('https://api.telegram.org/file/bot'+process.env.GEMBAY_SUPPORT_BOT_TOKEN+'/'+file.file_path,{signal:AbortSignal.timeout(7000)});
 if(!r.ok)return res.status(502).json({error:'Screenshot unavailable'});
 const bytes=Buffer.from(await r.arrayBuffer());
 if(bytes.length>5000000||bytes[0]!==255||bytes[1]!==216)return res.status(400).json({error:'Unsupported screenshot'});
 res.setHeader('Content-Type','image/jpeg');res.setHeader('X-Content-Type-Options','nosniff');return res.send(bytes);
 }
 return res.status(400).json({error:'Unknown action'});
 }catch{return res.status(503).json({error:'Support temporarily unavailable'})}
};
