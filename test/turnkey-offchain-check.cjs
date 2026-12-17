'use strict';
const c=require('node:crypto');
const fs=require('node:fs');
const wallet='UQDQDZz0K5r2aknA5OQNw_vKW0jU4y7ASAjHT5bhc91-UIed';
const walletId='8751ef7b-991e-5ef2-820b-b332690be967';
const org='716ae69c-1abb-4048-9bf4-f5e278adf02d';
const user='496c7d31-76ab-44cd-9cc7-88c47eafadbe';
let phase='configuration';
function check(x){if(!x)throw new Error('check failed')}
async function run(){
  check(process.env.GB_AUTO_PAYOUTS_ENABLED==='false');
  check(process.env.TURNKEY_ORGANIZATION_ID===org);
  const pub=process.env.TURNKEY_API_PUBLIC_KEY?.trim().toLowerCase();
  const priv=process.env.TURNKEY_API_PRIVATE_KEY?.trim();
  check(/^(02|03)[a-f0-9]{64}$/.test(pub||'')&&/^[a-fA-F0-9]{64}$/.test(priv||''));
  const ecdh=c.createECDH('prime256v1');ecdh.setPrivateKey(Buffer.from(priv,'hex'));
  check(ecdh.getPublicKey('hex','compressed')===pub);
  const xy=ecdh.getPublicKey();
  const key=c.createPrivateKey({format:'jwk',key:{kty:'EC',crv:'P-256',x:xy.subarray(1,33).toString('base64url'),y:xy.subarray(33).toString('base64url'),d:Buffer.from(priv,'hex').toString('base64url')}});
  async function post(path,body){
    const json=JSON.stringify(body);
    const signature=c.sign('sha256',Buffer.from(json),key).toString('hex');
    const stamp=Buffer.from(JSON.stringify({publicKey:pub,signature,scheme:'SIGNATURE_SCHEME_TK_API_P256'})).toString('base64url');
    const r=await fetch('https://api.turnkey.com/public/v1/'+path,{method:'POST',headers:{'Content-Type':'application/json','X-Stamp':stamp},body:json,signal:AbortSignal.timeout(15000),redirect:'error'});
    if(!r.ok){const err=await r.json().catch(()=>({}));const msg=String(err.message||'').toLowerCase();const categories=['policy','consensus','permission','denied','approval','hash','payload','encoding','length','ed25519','invalid','unsupported','signer','address','activity'];console.log('GemBay test HTTP status:',r.status,'category:',categories.filter(x=>msg.includes(x)).join(','),'code:',Number.isInteger(err.code)?err.code:'unknown');throw Error('API rejected')}
    return r.json();
  }
  phase='wallet account';
  const {account}=await post('query/get_wallet_account',{organizationId:org,walletId,address:wallet});
  check(account?.address===wallet&&account.walletId===walletId&&account.curve==='CURVE_ED25519');
  const pk=account.publicKey?.replace(/^0x/,'');
  check(/^[a-fA-F0-9]{64}$/.test(pk||''));
  console.log('GemBay test: expected ED25519 wallet verified');
  phase='nontransaction signature';
  // Random domain-separated digest; no TON message constructed or broadcast.
  const message=c.createHash('sha256').update('GEMBAY OFFCHAIN SIGNER HEALTH CHECK ONLY - NO TRANSACTION - ').update(c.randomBytes(32)).digest();
  const {activity}=await post('submit/sign_raw_payload',{type:'ACTIVITY_TYPE_SIGN_RAW_PAYLOAD_V2',timestampMs:String(Date.now()),organizationId:org,parameters:{signWith:wallet,payload:message.toString('hex'),encoding:'PAYLOAD_ENCODING_HEXADECIMAL',hashFunction:'HASH_FUNCTION_NOT_APPLICABLE'}});
  console.log('GemBay test activity status:',String(activity?.status||'unknown').replace(/[^A-Z_]/g,'').slice(0,60));
  check(activity?.status==='ACTIVITY_STATUS_COMPLETED');
  const sig=activity.result?.signRawPayloadResult??activity.result?.activity?.result?.signRawPayloadResult;
  check(/^[a-fA-F0-9]{64}$/.test(sig?.r||'')&&/^[a-fA-F0-9]{64}$/.test(sig?.s||''));
  const publicKey=c.createPublicKey({format:'der',type:'spki',key:Buffer.concat([Buffer.from('302a300506032b6570032100','hex'),Buffer.from(pk,'hex')])});
  check(c.verify(null,message,publicKey,Buffer.from(sig.r+sig.s,'hex')));
  console.log('GemBay test: ED25519 off-chain signature PASS; no transfer');
  fs.mkdirSync('public',{recursive:true});
  fs.writeFileSync('public/index.html','<!doctype html><html><meta charset="utf-8"><title>GemBay beta signer test</title><body>Off-chain signer test passed. Automatic payouts disabled. No transaction broadcast.</body></html>');
}
run().catch(()=>{console.error('GemBay beta signer test FAILED at '+phase);process.exitCode=1});
