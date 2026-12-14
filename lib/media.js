const {db}=require('./ton');
const {telegram}=require('./gifts');
const {gunzipSync}=require('node:zlib');
module.exports=async (req,res)=>{
 try {
  const {media,kind}=req.query;
  if(!require('./community').uuid(media)||!['thumb','animation'].includes(kind)) throw Error();
  const [row]=await db('tonbay_gifts?id=eq.'+media+'&delivery=neq.delivered&select='+kind);
  if(!row?.[kind]) throw Error();
  const {file_path}=await telegram('getFile',{file_id:row[kind]});
  if(!/^[\w/-]+\.(webp|jpg|jpeg|tgs|png)$/i.test(file_path)) throw Error();
  const response=await fetch('https://api.telegram.org/file/bot'+process.env.TELEGRAM_BOT_TOKEN+'/'+file_path,
    {signal:AbortSignal.timeout(4500),redirect:'error'});
  if(!response.ok || Number(response.headers.get('content-length'))>1048576) throw Error();
  const bytes=Buffer.from(await response.arrayBuffer());
  if(bytes.length>1048576) throw Error();
  res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('Cache-Control','public,max-age=3600,s-maxage=86400');
  if(kind==='animation'){
   const animation=JSON.parse(gunzipSync(bytes,{maxOutputLength:3000000}));
   if(!Array.isArray(animation.layers)||animation.assets?.some(x=>x.p)) throw Error();
   return res.json(animation);
  }
  res.setHeader('Content-Type',/webp$/i.test(file_path)?'image/webp':/png$/i.test(file_path)?'image/png':'image/jpeg');
  return res.end(bytes);
 }catch{return res.status(404).end()}
};
