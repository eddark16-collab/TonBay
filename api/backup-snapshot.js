'use strict';
const {authenticate}=require('../lib/backup-oidc');
const MAX=3500000,URL='https://mjdalmcebyupiygesibv.supabase.co';
function createHandler({authenticateToken=authenticate,fetcher=globalThis.fetch,env=process.env}={}){
 return async(req,res)=>{
  res.setHeader('Cache-Control','private, no-store, max-age=0');
  res.setHeader('X-Content-Type-Options','nosniff');
  if(req.method!=='POST')return res.status(405).json({error:'POST only'});
  if(env.VERCEL_ENV!=='production'||env.SUPABASE_URL?.replace(/\/$/,'')!==URL||!env.SUPABASE_SERVICE_ROLE_KEY)return res.status(404).json({error:'Unavailable'});
  if(!await authenticateToken(req.headers?.authorization))return res.status(401).json({error:'Unauthorized'});
  try{
   const key=env.SUPABASE_SERVICE_ROLE_KEY;
   const db=await fetcher(URL+'/rest/v1/rpc/gb_application_snapshot',{method:'POST',redirect:'error',signal:AbortSignal.timeout(15000),headers:{apikey:key,Authorization:'Bearer '+key,'Content-Type':'application/json'},body:'{}'});
   if(!db.ok||!db.body)throw Error('Snapshot unavailable');
   const reader=db.body.getReader(),chunks=[];let bytes=0;
   try{for(;;){const {done,value}=await reader.read();if(done)break;bytes+=value.length;if(bytes>MAX){await reader.cancel();throw Error('Size limit');}chunks.push(Buffer.from(value));}}finally{reader.releaseLock();}
   const raw=Buffer.concat(chunks),info=JSON.parse(raw.toString('utf8'));
   if(info?.format!=='gembay-app-snapshot-v1'||!Array.isArray(info.tables)||info.tables.length!==info.table_count||!info.tables.some(t=>t.name==='tonbay_users')||!info.tables.some(t=>t.name==='tonbay_gifts')||!info.tables.some(t=>t.name==='tonbay_topups')||!info.tables.some(t=>t.name==='tonbay_payouts'))throw Error('Invalid export');
   // Validate only; never re-encode parsed numeric values (nanoTON / bigint).
   res.setHeader('Content-Type','application/json; charset=utf-8');
   res.setHeader('Content-Disposition','attachment; filename="gembay.snapshot.json"');
   return res.status(200).send(raw);
  }catch{return res.status(503).json({error:'Backup unavailable; no archive should be retained'})}
 };
}
module.exports=createHandler();module.exports.createHandler=createHandler;
