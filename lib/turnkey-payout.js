'use strict';
const crypto = require('node:crypto');
const {Address, WalletContractV4, WalletContractV5R1} = require('@ton/ton');
const {HOT_WALLET,productionReady} = require('./auto-payout-config');

// Pinned to the dedicated payout wallet. Never accept a wallet, organization, URL,
// signing payload or authentication key from the Mini App.
const walletId = '8751ef7b-991e-5ef2-820b-b332690be967';
const organizationId = '716ae69c-1abb-4048-9bf4-f5e278adf02d';

function assert(ok, reason) {
  if (!ok) throw Error(reason);
}

// Fixed diagnostic labels only: never log credentials, raw provider replies or payloads.
function signerDiagnostic(error) {
  const stage=['configuration','wallet_lookup','wallet_identity','offchain_signature','adapter'].includes(error?.signerStage)?error.signerStage:'unknown';
  const http=Number.isInteger(error?.turnkeyHttp)&&error.turnkeyHttp>=400&&error.turnkeyHttp<=599?error.turnkeyHttp:null;
  const kind=['timeout','network','response','verification'].includes(error?.turnkeyKind)?error.turnkeyKind:'verification';
  return stage+' / '+(http?'HTTP '+http:kind);
}

function requireBeta() {
  assert(process.env.GB_AUTO_PAYOUTS_ENABLED === 'false' &&
    process.env.SUPABASE_URL?.replace(/\/$/, '') === 'https://wyedomdyknwvkfylljpf.supabase.co' &&
    process.env.TURNKEY_ORGANIZATION_ID === organizationId, 'Expected disabled beta configuration');
}

function client(live=false) {
  if(live)assert(productionReady()&&process.env.TURNKEY_ORGANIZATION_ID===organizationId,'Production signing unavailable');
  else requireBeta();
  const publicKey = process.env.TURNKEY_API_PUBLIC_KEY?.trim().toLowerCase();
  const secret = process.env.TURNKEY_API_PRIVATE_KEY?.trim();
  assert(/^(02|03)[a-f0-9]{64}$/.test(publicKey || '') && /^[a-f0-9]{64}$/i.test(secret || ''), 'API key format');
  const ecdh = crypto.createECDH('prime256v1');
  ecdh.setPrivateKey(Buffer.from(secret,'hex'));
  assert(ecdh.getPublicKey('hex','compressed') === publicKey, 'API key pair mismatch');
  const xy = ecdh.getPublicKey();
  const key = crypto.createPrivateKey({format:'jwk',key:{
    kty:'EC',crv:'P-256',x:xy.subarray(1,33).toString('base64url'),
    y:xy.subarray(33).toString('base64url'),d:Buffer.from(secret,'hex').toString('base64url')
  }});
  return async function post(path, fields) {
    const body = JSON.stringify({organizationId,...fields});
    const signature = crypto.sign('sha256',Buffer.from(body),key).toString('hex');
    const stamp = Buffer.from(JSON.stringify({publicKey,signature,scheme:'SIGNATURE_SCHEME_TK_API_P256'})).toString('base64url');
    let response;
    try { response = await fetch('https://api.turnkey.com/public/v1/'+path,{
      method:'POST',headers:{'Content-Type':'application/json','X-Stamp':stamp},
      body,signal:AbortSignal.timeout(15000),redirect:'error'
    }); } catch(e) { throw Object.assign(Error('Turnkey connection failed'),{turnkeyKind:['TimeoutError','AbortError'].includes(e?.name)?'timeout':'network'}); }
    const data = await response.json().catch(()=>null);
    if (!response.ok) {
      const tags=['policy','consensus','permission','denied','approval','hash','payload','encoding','ed25519','invalid','unsupported','signer','address'];
      const category=tags.filter(s=>String(data?.message||'').toLowerCase().includes(s)).join(',');
      throw Object.assign(Error('Turnkey HTTP '+response.status+' '+category),{turnkeyHttp:response.status});
    }
    assert(data && typeof data==='object','Invalid Turnkey response');
    return data;
  };
}

function wallets(publicKey) {
  const main = Address.parse(HOT_WALLET);
  const base = {workchain:0,publicKey};
  const version = WalletContractV5R1.create(base).address.equals(main) ? 'v5r1' :
    WalletContractV4.create(base).address.equals(main) ? 'v4r2' : null;
  assert(version,'ED25519 key does not derive the configured TON wallet');
  // A test-only flag on a mainnet address is insufficient. Bind a separate
  // wallet contract and signing domain to the TON testnet global id.
  const test = WalletContractV5R1.create({...base,walletId:{networkGlobalId:-3}});
  assert(!test.address.equals(main),'Network separation failed');
  return {version,test};
}

async function walletAccount(post) {
  const {account} = await post('query/get_wallet_account',{walletId,address:HOT_WALLET});
  assert(account?.address===HOT_WALLET && account.walletId===walletId && account.curve==='CURVE_ED25519','Unexpected wallet');
  const hex=account.publicKey?.replace(/^0x/,'');
  assert(/^[a-f0-9]{64}$/i.test(hex||''),'Invalid ED25519 public key');
  return Buffer.from(hex,'hex');
}

async function signDigest(post,pk,digest) {
  assert(Buffer.isBuffer(digest) && digest.length===32,'Invalid digest');
  const {activity}=await require('./turnkey-telemetry').observed(post,{
    type:'ACTIVITY_TYPE_SIGN_RAW_PAYLOAD_V2',timestampMs:String(Date.now()),
    parameters:{signWith:HOT_WALLET,payload:digest.toString('hex'),
      encoding:'PAYLOAD_ENCODING_HEXADECIMAL',hashFunction:'HASH_FUNCTION_NOT_APPLICABLE'}
  });
  assert(activity?.status==='ACTIVITY_STATUS_COMPLETED','Turnkey activity not completed');
  const result=activity.result?.signRawPayloadResult;
  assert(/^[a-f0-9]{64}$/i.test(result?.r||'') && /^[a-f0-9]{64}$/i.test(result?.s||''),'Malformed signature');
  const signature=Buffer.from(result.r+result.s,'hex');
  const publicKey=crypto.createPublicKey({format:'der',type:'spki',
    key:Buffer.concat([Buffer.from('302a300506032b6570032100','hex'),pk])});
  assert(crypto.verify(null,digest,publicKey,signature),'ED25519 signature invalid');
  return signature;
}

// No caller-supplied bytes, no transaction, no signature returned to the caller.
async function checkSigner() {
  const post=client();
  const pk=await walletAccount(post);
  const {version,test}=wallets(pk);
  const digest=crypto.createHash('sha256').update('GEMBAY OFFCHAIN SIGNER HEALTH CHECK ONLY - NO TRANSACTION - ').update(crypto.randomBytes(32)).digest();
  await signDigest(post,pk,digest);
  return {version,address:test.address.toString({testOnly:true,bounceable:false})};
}

// Read-only wallet identity and chain inspection. No raw signing capability
// is returned and no Turnkey signing activity is requested.
async function productionInspector(){
  let stage='configuration';
  try{
    const post=client(true);
    stage='wallet_lookup';
    const pk=await walletAccount(post);
    stage='wallet_identity';
    assert(wallets(pk).version==='v4r2','Unexpected TON wallet version');
    const wallet=WalletContractV4.create({workchain:0,publicKey:pk});
    stage='adapter';
    const {inspect}=require('./auto-payout-mainnet');
    return {preflight:to=>inspect(wallet,to)};
  }catch(e){
    throw Object.assign(Error('Wallet inspection unavailable'),{signerStage:stage,turnkeyHttp:e?.turnkeyHttp,turnkeyKind:e?.turnkeyKind});
  }
}

// No exported raw production signature method. The only spend path runs
// through the independently checked claim and single-use dispatch ledger.
async function productionSigner() {
  let stage='configuration';
  try {
  const post=client(true);
  stage='wallet_lookup';
  const pk=await walletAccount(post);
  stage='wallet_identity';
  assert(wallets(pk).version==='v4r2','Unexpected TON wallet version');
  const wallet=WalletContractV4.create({workchain:0,publicKey:pk});
  const digest=crypto.createHash('sha256').update('GEMBAY PRODUCTION OFFCHAIN CHECK V1 ').update(crypto.randomBytes(32)).digest();
  stage='offchain_signature';
  await signDigest(post,pk,digest);
  stage='adapter';
  const {inspect,broadcast}=require('./auto-payout-mainnet');
  const signer=require('./auto-payout-signer').createSigner({
    wallet,network:'mainnet',db:require('./ton').db,enabled:productionReady,
    inspect:(source,to)=>inspect(wallet,to),broadcast,sign:hash=>signDigest(post,pk,hash)
  });
  return {...signer,preflight:to=>inspect(wallet,to),
    activate:()=>require('./auto-payout-activation').activate(wallet,hash=>signDigest(post,pk,hash))};
  } catch(e) { throw Object.assign(Error(stage==='configuration'&&e?.message==='Production signing unavailable'?'Production signing unavailable':'Signer verification failed'),{signerStage:stage,turnkeyHttp:e?.turnkeyHttp,turnkeyKind:e?.turnkeyKind}); }
}

module.exports={checkSigner,productionSigner,productionInspector,signerDiagnostic};
