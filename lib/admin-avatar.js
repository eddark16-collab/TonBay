'use strict';
// Only the authenticated admin endpoint calls this helper. No Telegram file URL,
// bot token, file ID or private photo metadata is ever returned to the browser.
const MAX=128*1024,TTL=5*60*1000,cache=new Map(),pending=new Map();
const validId=id=>typeof id==='string'&&/^[1-9]\d{0,15}$/.test(id)&&Number.isSafeInteger(Number(id));
async function fetchAvatar(id,io={fetch:globalThis.fetch,token:process.env.TELEGRAM_BOT_TOKEN}){
 if(!validId(id)||!io.token)return null;
 const prefix='https://api.telegram.org/';
 async function call(method,body){
  const r=await io.fetch(prefix+'bot'+io.token+'/'+method,{method:'POST',redirect:'error',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(3500)});
  if(!r.ok)throw Error('Telegram unavailable');
  const data=await r.json();if(!data.ok)throw Error('Telegram unavailable');return data.result;
 }
 const result=await call('getUserProfilePhotos',{user_id:Number(id),limit:1});
 const sizes=result?.photos?.[0];
 if(!Array.isArray(sizes)||!sizes.length)return null;
 const size=sizes.filter(p=>typeof p.file_id==='string'&&p.file_id.length<=512&&Number.isFinite(p.width)&&Number.isFinite(p.height)&&p.width>0&&p.height>0&&(p.file_size==null||p.file_size<=MAX)).sort((a,b)=>a.width*a.height-b.width*b.height).find(p=>p.width>=80&&p.height>=80);
 if(!size)return null;
 const file=await call('getFile',{file_id:size.file_id});
 if(typeof file?.file_path!=='string'||!/^photos\/[a-zA-Z0-9_-]+\.jpe?g$/i.test(file.file_path)||(file.file_size!=null&&file.file_size>MAX))return null;
 const r=await io.fetch(prefix+'file/bot'+io.token+'/'+file.file_path,{redirect:'error',signal:AbortSignal.timeout(3500)});
 if(!r.ok||!r.body||Number(r.headers.get('content-length')||0)>MAX)return null;
 const reader=r.body.getReader(),parts=[];let length=0;
 try{
  for(;;){const {done,value}=await reader.read();if(done)break;length+=value.byteLength;if(length>MAX)return null;parts.push(Buffer.from(value));}
 }finally{await reader.cancel().catch(()=>{});}
 const bytes=Buffer.concat(parts);
 if(bytes.length<4||bytes[0]!==255||bytes[1]!==216||bytes[bytes.length-2]!==255||bytes[bytes.length-1]!==217)return null;
 return bytes.toString('base64');
}
async function avatar(id){
 if(!validId(id))return null;
 const hit=cache.get(id);if(hit&&hit.until>Date.now())return hit.photo;
 if(pending.has(id))return pending.get(id);
 if(pending.size>=4)return null;
 const work=fetchAvatar(id).then(photo=>{
  if(cache.size>=128)cache.delete(cache.keys().next().value);
  cache.set(id,{photo,until:Date.now()+(photo?TTL:60000)});return photo;
 }).catch(()=>null).finally(()=>pending.delete(id));
 pending.set(id,work);return work;
}
module.exports={avatar,fetchAvatar,validId};
