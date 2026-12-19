'use strict';
const reportKinds=new Set(['dashboard','gifts','gift','referrals','health','notifications','giveaway','audit','user']);
const uid=x=>typeof x==='string'&&/^[1-9]\d{0,15}$/.test(x)&&Number.isSafeInteger(Number(x));
const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(x);
const date=x=>typeof x==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(x)&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString().slice(0,10)===x;
function reportParams(section,p){
 if(!reportKinds.has(section)||!p||typeof p!=='object'||Array.isArray(p))return null;
 switch(section){
  case 'dashboard':return [7,30,90].includes(p.days)?{days:p.days}:null;
  case 'gifts':return Number.isInteger(p.page)&&p.page>=0&&p.page<=10000&&typeof p.search==='string'&&p.search.length<=100&&['all','listed','stored','requested','approved','delivered'].includes(p.state)?{page:p.page,search:p.search,state:p.state}:null;
  case 'gift':return uuid(p.id)?{id:p.id}:null;
  case 'referrals':return date(p.from)&&date(p.to)&&Date.parse(p.to)>Date.parse(p.from)&&Date.parse(p.to)-Date.parse(p.from)<=90*86400000?{from:p.from,to:p.to}:null;
  case 'user':return uid(p.target)?{target:p.target}:null;
  default:return {};
 }
}
function actionParams(op,p){
 if(!p||typeof p!=='object'||Array.isArray(p))return null;
 if(op==='draft')return uuid(p.id)&&typeof p.text==='string'&&p.text.trim().length>=1&&p.text.trim().length<=3000&&(p.target===''||uid(p.target))?{id:p.id,text:p.text.trim(),target:p.target}:null;
 if(op==='confirm'||op==='cancel')return uuid(p.id)&&(op==='cancel'||p.confirmation==='SEND')?{id:p.id,confirmation:op==='confirm'?'SEND':null}:null;
 if(op==='lock')return uid(p.target)&&p.target!=='8176178257'&&p.confirmation===p.target&&typeof p.reason==='string'&&p.reason.trim().length>=10&&p.reason.trim().length<=300?{target:p.target,confirmation:p.confirmation,reason:p.reason.trim()}:null;
 return null;
}
async function adminPro(body,actor,res,db,production){
 if(actor!==8176178257)return res.status(403).json({error:'Admin access required.'});
 const write=body.action==='adminProAction';
 const params=write?actionParams(body.operation,body.params):reportParams(body.section,body.params);
 if(!params)return res.status(400).json({error:'Invalid request.'});
 if(write&&!production())return res.status(403).json({error:'Administrative actions available only in production.'});
 try{
  const result=await db('rpc/gb_admin_pro_'+(write?'action':'report'),'POST',write?{actor,operation:body.operation,params}:{actor,section:body.section,params});
  if(result==null)return res.status(404).json({error:'Report unavailable.'});
  return res.json(result);
 }catch{return res.status(503).json({error:write?'Action outcome unavailable. Refresh the audit or queue before trying again.':'Report unavailable. Try again.'});}
}
module.exports={adminPro,reportParams,actionParams};
