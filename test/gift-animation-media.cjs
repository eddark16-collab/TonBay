'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),{gzipSync}=require('node:zlib');
const source=fs.readFileSync(path.join(__dirname,'../lib/media.js'),'utf8');
const data={w:512,h:512,fr:60,ip:0,op:180,layers:[{ty:4,shapes:[]}]};
function setup({fragment=true,bot=true,slug='TimelessBook-66007',asset=data}={}){
 const urls=[];const headers={};let status=200,result;
 const module={exports:{}};
 const bytes=Buffer.from(JSON.stringify(asset));
 const request=async url=>{urls.push(url);const ok=url.includes('nft.fragment.com')?fragment:bot;return {ok,headers:{get:()=>null},arrayBuffer:async()=>url.endsWith('.tgs')?gzipSync(bytes):bytes}};
 const req=name=>name==='./ton'?{db:async()=>[{slug,animation:'saved'}]}:name==='./gifts'?{telegram:async()=>({file_path:'stickers/file.tgs'})}:name==='./community'?{uuid:()=>true}:require(name);
 new Function('require','module','fetch',source)(req,module,request);
 const res={setHeader:(k,v)=>headers[k]=v,json:v=>result=v,status:n=>{status=n;return res},end:()=>{}};
 return {run:async()=>{await module.exports({query:{media:'12345678-1234-1234-1234-123456789abc',kind:'animation'}},res);return {urls,headers,status,result}}};
}
test('original full Fragment asset selected by saved slug',async()=>{
 const r=await setup().run();assert.equal(r.status,200);assert.equal(r.headers['X-Gift-Animation-Source'],'fragment');assert.equal(r.urls[0],'https://nft.fragment.com/gift/timelessbook-66007.lottie.json');assert.deepEqual(r.result,data);
});
test('Telegram TGS fallback after Fragment failure',async()=>{
 const r=await setup({fragment:false}).run();assert.equal(r.status,200);assert.equal(r.headers['X-Gift-Animation-Source'],'telegram');assert.deepEqual(r.result,data);
});
test('invalid slugs cannot select arbitrary URLs; executable expressions are rejected',async()=>{
 const r=await setup({slug:'../../bad',bot:false}).run();assert.equal(r.status,404);assert.ok(r.urls.every(u=>!u.includes('nft.fragment.com')));
 const bad=await setup({asset:{...data,layers:[{x:'expression'}]}}).run();assert.equal(bad.status,404);
});
