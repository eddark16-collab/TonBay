'use strict';const {test}=require('node:test');const assert=require('node:assert/strict');const {createHmac}=require('node:crypto');
const verify=require('../lib/telegram');const api=require('../api/nfts');
const response=()=>({code:200,setHeader(){},status(c){this.code=c;return this},json(body){return {code:this.code,body}}});
function signed(){const p=new URLSearchParams({auth_date:String(Math.floor(Date.now()/1000)),user:'{"id":123}'});const secret=createHmac('sha256','WebAppData').update('fixture').digest();p.set('hash',createHmac('sha256',secret).update([...p].sort(([a],[b])=>a.localeCompare(b)).map(x=>x.join('=')).join('\n')).digest('hex'));return p.toString()}
test('wallet NFT reads require signed Telegram identity and respect distributed limit',async t=>{
 const old={...process.env};t.after(()=>{for(const k of ['TELEGRAM_BOT_TOKEN','TONAPI_KEY','SUPABASE_URL','SUPABASE_SERVICE_ROLE_KEY'])if(old[k]===undefined)delete process.env[k];else process.env[k]=old[k]});
 process.env.TELEGRAM_BOT_TOKEN='fixture';process.env.TONAPI_KEY='fixture';process.env.SUPABASE_URL='https://wyedomdyknwvkfylljpf.supabase.co';process.env.SUPABASE_SERVICE_ROLE_KEY='fixture';
 let allowed=false;const calls=[];
 t.mock.method(global,'fetch',async(url,o)=>{calls.push(String(url));if(String(url).includes('gb_protection_take')){assert.deepEqual(JSON.parse(o.body),{person:123,bucket:'gift-read'});return Response.json(allowed)}if(String(url).includes('gb_record_ton_read'))return Response.json(true);assert.match(String(url),/tonapi\.io\/v2\/accounts\/.*\/nfts/);return Response.json({nft_items:[]})});
 const req={method:'GET',query:{address:'0:'+'1'.repeat(64)},headers:{}};
 assert.equal((await api(req,response())).code,401);assert.equal(calls.length,0);
 req.headers['x-telegram-init-data']=signed();const blocked=response();await api(req,blocked);assert.equal(blocked.code,429);assert.equal(calls.length,1);
 allowed=true;assert.equal((await api(req,response())).code,200);assert.equal(calls.filter(x=>x.includes('tonapi.io')).length,1);assert.equal(calls.filter(x=>x.includes('gb_record_ton_read')).length,1);
});
