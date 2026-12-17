'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const {Address,WalletContractV4,WalletContractV5R1}=require('@ton/ton');
const {HOT_WALLET}=require('../lib/auto-payout-config');
const {productionInspector}=require('../lib/turnkey-payout');

test('routine inspection authenticates wallet identity without requesting a signature',async t=>{
 const original=process.env;
 t.after(()=>{process.env=original});
 const key=crypto.createECDH('prime256v1');key.generateKeys();
 process.env={...original,VERCEL_ENV:'production',VERCEL_PROJECT_ID:'prj_eHH6cDQCzT4d7P3upE9jknk7nUuA',
 SUPABASE_URL:'https://mjdalmcebyupiygesibv.supabase.co',GB_AUTO_PAYOUTS_ENABLED:'true',TONAPI_KEY:'fixture',
 TURNKEY_ORGANIZATION_ID:'716ae69c-1abb-4048-9bf4-f5e278adf02d',TURNKEY_API_PUBLIC_KEY:key.getPublicKey('hex','compressed'),
 TURNKEY_API_PRIVATE_KEY:key.getPrivateKey('hex').padStart(64,'0')};
 const hot=Address.parse(HOT_WALLET),wallet={address:hot},calls=[];
 t.mock.method(WalletContractV4,'create',()=>wallet);
 t.mock.method(WalletContractV5R1,'create',()=>({address:Address.parseRaw('0:'+'a'.repeat(64))}));
 t.mock.method(global,'fetch',async(url)=>{
  calls.push(url);
  assert.equal(url,'https://api.turnkey.com/public/v1/query/get_wallet_account');
  return {ok:true,json:async()=>({account:{address:HOT_WALLET,walletId:'8751ef7b-991e-5ef2-820b-b332690be967',curve:'CURVE_ED25519',publicKey:'b'.repeat(64)}})};
 });
 const mainnet=require('../lib/auto-payout-mainnet');
 t.mock.method(mainnet,'inspect',async(w,to)=>{assert.equal(w,wallet);assert.equal(to,undefined);return {active:true}});
 const inspector=await productionInspector();
 assert.deepEqual(Object.keys(inspector),['preflight']);
 assert.deepEqual(await inspector.preflight(),{active:true});
 assert.equal(calls.length,1);
 process.env.VERCEL_ENV='preview';
 await assert.rejects(productionInspector(),/Wallet inspection unavailable/);
 assert.equal(calls.length,1);
});
