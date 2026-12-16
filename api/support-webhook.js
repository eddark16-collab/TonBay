const crypto=require('node:crypto');
const {db}=require('../lib/ton');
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
async function handle(u){
 const c=u.callback_query,m=c?c.message:u.message,f=c?c.from:m?.from;
 if(!validId(f?.id)||f.is_bot||m?.chat?.type!=='private'||m.chat.id!==f.id||m.business_connection_id||!Number.isSafeInteger(u.update_id))return;
 const id=f.id,txt=typeof m.text==='string'?m.text.trim():'';
 if(c){await bot('answerCallbackQuery',{callback_query_id:c.id}).catch(()=>{});const k=typeof c.data==='string'?c.data:'';
 if(k==='mine'){const rows=await db('gb_support_tickets?uid=eq.'+id+'&select=id,category,status,answer&order=created.desc&limit=5');return send(id,rows.length?rows.map(t=>t.id+' · '+categories[t.category]+' · '+t.status+(t.answer?'\nSupport: '+t.answer.slice(0,450):'')).join('\n\n'):'No tickets yet.',menu)}
 const cat=k.startsWith('new:')?k.slice(4):'';if(!Object.hasOwn(categories,cat))return;
 await db('gb_support_drafts?on_conflict=uid','POST',{uid:id,category:cat,expires:new Date(Date.now()+900000).toISOString()},'resolution=merge-duplicates,return=representation');
 return send(id,categories[cat]+'\nDescribe the issue in one message. Include a transaction reference or gift name/number if relevant. You may attach one screenshot with a caption. /cancel to cancel. Do not include secrets.');}
 if(txt==='/start'||txt.startsWith('/start ')||txt==='/menu'||txt==='/help')return home(id);
 if(txt==='/cancel'){await db('gb_support_drafts?uid=eq.'+id,'DELETE');return home(id)}
 if(txt==='/queue'&&admin(id)){const rows=await db('gb_support_tickets?status=eq.open&select=id,category,created&order=created.asc&limit=10');return send(id,rows.length?rows.map(t=>t.id+' · '+categories[t.category]).join('\n')+'\nUse /ticket ID to inspect.':'No open tickets.')}
 const cmd=txt.match(/^\/(ticket|reply|close)\s+(\S+)(?:\s+([\s\S]+))?$/);
 if(cmd){if(!admin(id)||!uuid.test(cmd[2]))return send(id,'Command unavailable.');const key=cmd[2];const rows=await db('gb_support_tickets?id=eq.'+key+'&limit=1');const t=rows[0];if(!t)return send(id,'Ticket not found.');
 if(cmd[1]==='ticket'){await send(id,t.id+' · '+categories[t.category]+' · '+t.status+'\n\n'+t.body+(t.answer?'\n\nSupport: '+t.answer:''));if(t.photo)await bot('sendPhoto',{chat_id:id,photo:t.photo,protect_content:true});return}
 if(cmd[1]==='close'){await db('gb_support_tickets?id=eq.'+key,'PATCH',{status:'closed'});return send(id,'Ticket closed.')}
 const answer=(cmd[3]||'').trim();if(!answer||answer.length>3000||t.status==='closed')return send(id,'Reply must contain 1–3000 characters and ticket must not be closed.');
 await db('gb_support_tickets?id=eq.'+key+'&status=neq.closed','PATCH',{answer,status:'answered',answered_at:new Date().toISOString()});
 try{await send(t.uid,'GemBay Support · '+key+'\n\n'+answer);return send(id,'Reply saved and sent.')}catch{return send(id,'Reply saved; Telegram delivery not confirmed. User can view it in My Support Tickets.')}
 }
 if(txt.startsWith('/'))return home(id);
 const photo=Array.isArray(m.photo)?m.photo.at(-1)?.file_id:null;
 const body=(photo?String(m.caption||''):txt).trim();
 if((!body&&!photo)||body.length>3000||photo&&photo.length>512)return send(id,'Send a text message or a screenshot with a short caption.');
 const result=await db('rpc/gb_support_create','POST',{person:id,event:u.update_id,details:body,attachment:photo||null});
 if(result.error)return send(id,result.error,menu);
 if(!result.duplicate&&/^\d+$/.test(process.env.GEMBAY_SUPPORT_ADMIN_ID||''))await send(Number(process.env.GEMBAY_SUPPORT_ADMIN_ID),'New GemBay support ticket '+result.id+'\nUse /ticket '+result.id).catch(()=>{});
 return send(id,'Ticket received: '+result.id+'\nCheck My Support Tickets for an answer.',menu);
}
module.exports=async(req,res)=>{
 res.setHeader('Cache-Control','no-store');
 if(req.method!=='POST')return res.status(405).json({error:'POST only'});
 if(!secure(req.headers['x-telegram-bot-api-secret-token'],process.env.GEMBAY_SUPPORT_WEBHOOK_SECRET)||!process.env.GEMBAY_SUPPORT_BOT_TOKEN||process.env.GEMBAY_SUPPORT_BOT_TOKEN===process.env.TELEGRAM_BOT_TOKEN)return res.status(401).json({error:'Unauthorized'});
 try{await handle(req.body||{});return res.json({ok:true})}catch{return res.status(503).json({error:'Support temporarily unavailable'})}
};
