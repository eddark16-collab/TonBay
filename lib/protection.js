'use strict';
// These are admission counters, not provider billing records. Never gate cron,
// signing, reconciliation, cancellation, withdrawal or other money movement.
const active=()=>['https://mjdalmcebyupiygesibv.supabase.co','https://wyedomdyknwvkfylljpf.supabase.co'].includes(process.env.SUPABASE_URL?.replace(/\/$/,''));
async function admit(db,uid,scope,res,enabled=active()){
 if(!enabled)return true;
 let allowed;
 try{allowed=await db('rpc/gb_protection_take','POST',{person:uid,bucket:scope});}
 catch{res.status(503).json({error:'Protection temporarily unavailable. Try again.'});return false;}
 if(allowed===true)return true;
 if(allowed!==false){res.status(503).json({error:'Protection temporarily unavailable. Try again.'});return false;}
 res.setHeader('Retry-After','60');
 res.status(429).json({error:'Too many requests. Try again in a minute.'});return false;
}
function validPeriod(from,to,now=new Date()){
 const valid=x=>typeof x==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(x)&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString().slice(0,10)===x;
 return valid(from)&&valid(to)&&Date.parse(to)>Date.parse(from)&&Date.parse(to)-Date.parse(from)<=90*86400000&&to<=new Date(now.getTime()+86400000).toISOString().slice(0,10);
}
module.exports={admit,active,validPeriod};
