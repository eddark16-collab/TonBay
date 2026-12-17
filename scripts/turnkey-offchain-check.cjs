'use strict';
// Explicitly invoked beta-only check. No changes to the deployed site or ledger.
const {checkSigner}=require('../lib/turnkey-payout');

async function run() {
  const {version,address}=await checkSigner();
  console.log('GemBay ED25519 off-chain signature PASS, wallet '+version+', no transfer');
  console.log('GemBay V5R1 testnet-only address '+address);
  const res=await fetch('https://testnet.toncenter.com/api/v2/getAddressInformation?address='+encodeURIComponent(address),{
    redirect:'error',signal:AbortSignal.timeout(10000)
  });
  const info=await res.json().catch(()=>null);
  if (!info?.ok || !/^\d+$/.test(String(info.result?.balance??''))) throw Error('Testnet balance unavailable, HTTP '+res.status);
  console.log('GemBay testnet balance (nanoTON) '+info.result.balance);
}

if(require.main===module){
  if(process.argv[2]!=='--beta-check')throw Error('Use npm run check:beta-signer inside isolated beta only');
  run().catch(err=>{
    // Do not print requests, remote bodies, stacks or credentials.
    const safe=/^(?:Turnkey HTTP \d+ [a-z0-9,]*|Testnet balance unavailable, HTTP \d+|[A-Za-z0-9 .-]{1,65})$/.test(err.message);
    console.error('GemBay beta check failed',safe?err.message:'Request failed');
    process.exitCode=1;
  });
}
