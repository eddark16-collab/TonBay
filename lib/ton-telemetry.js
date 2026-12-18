'use strict';
// No request URL, addresses, user IDs, keys or payloads enter telemetry.
// Best-effort bounded database write; never retry or change the provider result.
async function record(provider,outcome,io={fetch:globalThis.fetch,env:process.env}){
 const url=io.env.SUPABASE_URL?.replace(/\/$/,'');
 if(!['https://mjdalmcebyupiygesibv.supabase.co','https://wyedomdyknwvkfylljpf.supabase.co'].includes(url)||!io.env.SUPABASE_SERVICE_ROLE_KEY)return;
 const key=io.env.SUPABASE_SERVICE_ROLE_KEY;
 try{const r=await io.fetch(url+'/rest/v1/rpc/gb_record_ton_read',{method:'POST',redirect:'error',signal:AbortSignal.timeout(500),headers:{apikey:key,Authorization:'Bearer '+key,'Content-Type':'application/json'},body:JSON.stringify({source_name:provider,result_name:outcome})});if(r.body)await r.body.cancel().catch(()=>{});}catch{}
}
async function observed(fetcher,url,opts,recordFn,provider){
 let result;
 try{result=await fetcher(url,opts);}catch(e){try{await recordFn(provider,'network_error')}catch{}throw e;}
 try{await recordFn(provider,result.ok?'ok':result.status===429?'rate_limited':'http_error')}catch{}
 return result;
}
module.exports={record,observed};
