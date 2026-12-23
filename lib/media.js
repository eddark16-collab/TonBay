const {db}=require('./ton');
const {telegram}=require('./gifts');
const {gunzipSync}=require('node:zlib');
function checkedAnimation(bytes){
 if(bytes.length>1048576)throw Error('size');
 const raw=bytes[0]===31&&bytes[1]===139?gunzipSync(bytes,{maxOutputLength:3000000}):bytes;
 const data=JSON.parse(raw.toString('utf8'));
 if(!Array.isArray(data.layers)||!data.layers.length||!Number.isFinite(data.fr)||data.fr<=0||data.fr>120||!Number.isFinite(data.ip)||!Number.isFinite(data.op)||data.op<=data.ip||!Number.isFinite(data.w)||!Number.isFinite(data.h)||data.w<=0||data.h<=0||data.w>2048||data.h>2048||data.assets?.some(x=>x.p||x.u))throw Error('format');
 // Disallow executable Lottie expressions from external assets.
 const pending=[data];let nodes=0;
 while(pending.length){const v=pending.pop();if(!v||typeof v!=='object')continue;if(++nodes>250000)throw Error('complexity');for(const [k,x] of Object.entries(v)){if(k==='x'&&typeof x==='string')throw Error('expression');if(x&&typeof x==='object')pending.push(x);}}
 return data;
}
async function readBytes(url,timeout=4500){
 const response=await fetch(url,{signal:AbortSignal.timeout(timeout),redirect:'error'});
 if(!response.ok||Number(response.headers.get('content-length'))>1048576)throw Error('download');
 const bytes=Buffer.from(await response.arrayBuffer());if(bytes.length>1048576)throw Error('size');return bytes;
}
async function botBytes(fileId){
 const {file_path}=await telegram('getFile',{file_id:fileId});
 if(!/^[\w/-]+\.(webp|jpg|jpeg|tgs|png)$/i.test(file_path))throw Error('path');
 return {file_path,bytes:await readBytes('https://api.telegram.org/file/bot'+process.env.TELEGRAM_BOT_TOKEN+'/'+file_path)};
}
module.exports=async(req,res)=>{
 try{
  const {media,kind}=req.query;
  if(!require('./community').uuid(media)||!['thumb','animation'].includes(kind))throw Error('request');
  const [row]=await db('tonbay_gifts?id=eq.'+media+'&delivery=neq.delivered&select=slug,'+kind);
  if(!row)throw Error('missing');
  if(kind==='animation'){
   let data,source;
   // The public Fragment asset is the original full collectible (model, symbol and backdrop).
   // Only a validated stored slug can select the fixed external host.
   if(/^[A-Za-z0-9_]+-\d+$/.test(row.slug||'')){
    try{data=checkedAnimation(await readBytes('https://nft.fragment.com/gift/'+row.slug.toLowerCase()+'.lottie.json'));source='fragment';}catch{}
    if(!data)try{data=checkedAnimation(await readBytes('https://nft.fragment.com/gift/'+row.slug.toLowerCase()+'.tgs'));source='fragment';}catch{}
   }
   if(!data&&row.animation)try{data=checkedAnimation((await botBytes(row.animation)).bytes);source='telegram';}catch{}
   if(!data){console.warn('gift animation unavailable: original sources failed');throw Error('unavailable');}
   res.setHeader('X-Content-Type-Options','nosniff');
   res.setHeader('Cache-Control','public,max-age=3600,s-maxage=86400');
   res.setHeader('X-Gift-Animation-Source',source);
   return res.json(data);
  }
  if(!row.thumb)throw Error('missing');
  const {file_path,bytes}=await botBytes(row.thumb);
  res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('Cache-Control','public,max-age=3600,s-maxage=86400');
  res.setHeader('Content-Type',/webp$/i.test(file_path)?'image/webp':/png$/i.test(file_path)?'image/png':'image/jpeg');
  return res.end(bytes);
 }catch{return res.status(404).end()}
};
