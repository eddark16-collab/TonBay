'use strict';
// Best-effort telemetry, exactly one write per signing request, no retries.
// Failure must never change signing/withdrawal results. Never log payload or keys.
async function record(completed,io={fetch:globalThis.fetch,env:process.env}){
 const url=io.env.SUPABASE_URL?.replace(/\/$/,'');
 if(!['https://mjdalmcebyupiygesibv.supabase.co','https://wyedomdyknwvkfylljpf.supabase.co'].includes(url)||!io.env.SUPABASE_SERVICE_ROLE_KEY)return;
 const key=io.env.SUPABASE_SERVICE_ROLE_KEY;
 try{
  const r=await io.fetch(url+'/rest/v1/rpc/gb_record_turnkey_sign',{method:'POST',redirect:'error',signal:AbortSignal.timeout(700),headers:{apikey:key,Authorization:'Bearer '+key,'Content-Type':'application/json'},body:JSON.stringify({completed_ok:completed===true})});
  if(!r.ok)console.warn('Turnkey cost telemetry unavailable');
  if(r.body)await r.body.cancel().catch(()=>{});
 }catch{console.warn('Turnkey cost telemetry unavailable')}
}
async function observed(post,fields,recordFn=record){
 let completed=false;
 try{
  const result=await post('submit/sign_raw_payload',fields);
  completed=result?.activity?.status==='ACTIVITY_STATUS_COMPLETED';
  return result;
 }finally{try{await recordFn(completed)}catch{}}
}
module.exports={record,observed};
