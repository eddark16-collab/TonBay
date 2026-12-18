'use strict';
// Read-only retries. Never use this helper to sign, submit, or broadcast.
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const {record,observed}=require('./ton-telemetry');
async function readTon(url,options={},io={fetch:globalThis.fetch,sleep,record}){
 const u=new URL(url);
 const allowed=(u.hostname==='tonapi.io'&&/^\/v2\/(?:accounts\/[^/]+(?:\/nfts)?|blockchain\/accounts\/[^/]+(?:\/transactions)?)$/.test(u.pathname))||
   (u.hostname==='toncenter.com'&&u.pathname==='/api/v2/getAddressInformation');
 if(u.protocol!=='https:'||!allowed||u.username||u.password||
   String(options.method||'GET').toUpperCase()!=='GET'||options.body!=null)
   throw Error('Read-only TON request required');
 const provider=u.hostname==='tonapi.io'?'tonapi':'toncenter';
 const get=()=>observed(io.fetch,url,{...options,method:'GET',redirect:'error'},io.record||(()=>{}),provider);
 const r=await get();
 if(r.status!==429)return r;
 const value=r.headers.get('Retry-After');
 const seconds=value===null?1.5:(/^\d+(?:\.\d+)?$/.test(value)?Number(value):Math.max(0,(Date.parse(value)-Date.now())/1000));
 // One bounded retry only. Respect long server backoff by deferring.
 if(!Number.isFinite(seconds)||seconds>3||options.signal?.aborted)return r;
 if(r.body)await r.body.cancel().catch(()=>{});
 await io.sleep(Math.max(1500,Math.ceil(seconds*1000)));
 if(options.signal?.aborted)throw Error('TON read timed out');
 return get();
}
module.exports={readTon};
