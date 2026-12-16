const verify=require('../lib/telegram');
const {db}=require('../lib/ton');
const uuid=/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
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
 if(!Number.isSafeInteger(user?.id)||String(user.id)!==process.env.GEMBAY_SUPPORT_ADMIN_ID)return res.status(403).json({error:'Administrator only. Reopen GemBay in Telegram.'});
 try{
 if(b.action==='count'){const rows=await db('gb_support_tickets?unread=eq.true&status=neq.closed&select=id&limit=1000');return res.json({count:rows.length});}
 if(b.action==='list'){
 const status=['open','answered','closed'].includes(b.status)?b.status:'open';
 const offset=Number.isInteger(b.offset)&&b.offset>=0&&b.offset<=100000?b.offset:0;
 const rows=await db('gb_support_tickets?status=eq.'+status+'&select=id,uid,category,body,status,created,answer,answered_at,priority,unread&order=created.desc,id.desc&limit=21&offset='+offset);
 return res.json({tickets:rows.slice(0,20),more:rows.length>20});
 }
 if(typeof b.id!=='string'||!uuid.test(b.id))return res.status(400).json({error:'Invalid ticket'});
 const [t]=await db('gb_support_tickets?id=eq.'+b.id+'&limit=1');
 if(!t)return res.status(404).json({error:'Ticket not found'});
 if(b.action==='view'){const {photo,event_id,...ticket}=t;const messages=await db('gb_support_messages?ticket=eq.'+t.id+'&select=sender,body,created&order=created.desc,id.desc&limit=200');return res.json({ticket,hasPhoto:!!photo,messages:messages.reverse()})}
 if(b.action==='photo'){
 if(!t.photo)return res.status(404).json({error:'No screenshot'});
 const file=await telegram('getFile',{file_id:t.photo});
 if(!/^[a-zA-Z0-9_./-]+$/.test(file.file_path||'')||file.file_path.includes('..')||file.file_size>5000000)return res.status(400).json({error:'Unsupported screenshot'});
 const r=await fetch('https://api.telegram.org/file/bot'+process.env.GEMBAY_SUPPORT_BOT_TOKEN+'/'+file.file_path,{signal:AbortSignal.timeout(7000)});
 if(!r.ok)return res.status(502).json({error:'Screenshot unavailable'});
 const bytes=Buffer.from(await r.arrayBuffer());
 if(bytes.length>5000000||bytes[0]!==255||bytes[1]!==216)return res.status(400).json({error:'Unsupported screenshot'});
 res.setHeader('Content-Type','image/jpeg');res.setHeader('X-Content-Type-Options','nosniff');return res.send(bytes);
 }
 if(b.action==='priority'){if(!['normal','high','urgent'].includes(b.priority))return res.status(400).json({error:'Invalid priority'});await db('gb_support_tickets?id=eq.'+t.id,'PATCH',{priority:b.priority});return res.json({ok:true});}
 if(b.action==='seen'){await db('gb_support_tickets?id=eq.'+t.id,'PATCH',{unread:false});return res.json({ok:true});}
 if(b.action==='close'){await db('gb_support_tickets?id=eq.'+t.id,'PATCH',{status:'closed',unread:false});return res.json({ok:true})}
 if(b.action==='reply'){
 const answer=typeof b.answer==='string'?b.answer.trim():'';
 if(!answer||answer.length>3000||t.status==='closed')return res.status(400).json({error:'Invalid reply or closed ticket'});
 const rows=await db('gb_support_tickets?id=eq.'+t.id+'&status=neq.closed','PATCH',{answer,status:'answered',unread:false,answered_at:new Date().toISOString()});
 if(!rows.length)return res.status(409).json({error:'Ticket closed'});
 let delivered=false;try{await telegram('sendMessage',{chat_id:t.uid,text:'GemBay Support · '+t.id+'\n\n'+answer,reply_markup:{inline_keyboard:[[{text:'Continue conversation',callback_data:'follow:'+t.id}]]},protect_content:true,link_preview_options:{is_disabled:true}});delivered=true}catch{}
 return res.json({ok:true,delivered});
 }
 return res.status(400).json({error:'Unknown action'});
 }catch{return res.status(503).json({error:'Support temporarily unavailable'})}
};
