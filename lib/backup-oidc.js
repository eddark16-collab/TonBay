'use strict';
// Dedicated private GitHub workflow identity. No user-provided issuer/key URL.
const {createPublicKey,verify}=require('node:crypto');
const issuer='https://token.actions.githubusercontent.com';
const audience='https://tonbay.vercel.app/api/backup-snapshot';
const repository='eddark16-collab/GemBay-Backups';
const claims={iss:issuer,aud:audience,repository,repository_id:'1502081010',repository_owner_id:'365471105',repository_visibility:'private',ref:'refs/heads/main',ref_type:'branch',workflow_ref:repository+'/.github/workflows/backup.yml@refs/heads/main',runner_environment:'github-hosted'};
function decode(part){if(!/^[A-Za-z0-9_-]+$/.test(part))throw Error('Invalid token');return JSON.parse(Buffer.from(part,'base64url').toString('utf8'))}
async function authenticate(header,{fetcher=globalThis.fetch,now=Math.floor(Date.now()/1000)}={}){
 try{
  if(typeof header!=='string'||header.length>20000||!header.startsWith('Bearer '))return false;
  const parts=header.slice(7).split('.');if(parts.length!==3||!parts.every(x=>/^[A-Za-z0-9_-]+$/.test(x)))return false;
  const [h,p,s]=parts,head=decode(h),payload=decode(p);
  if(head.alg!=='RS256'||typeof head.kid!=='string'||head.kid.length>200||head.crit||head.jku||head.jwk||head.x5u)return false;
  for(const [k,v] of Object.entries(claims))if(payload[k]!==v)return false;
  if(!['repo:eddark16-collab/GemBay-Backups:ref:refs/heads/main','repo:eddark16-collab@365471105/GemBay-Backups@1502081010:ref:refs/heads/main'].includes(payload.sub))return false;
  if(!['workflow_dispatch','schedule','push'].includes(payload.event_name)||payload.actor_id!=='365471105'||payload.job_workflow_ref&&payload.job_workflow_ref!==claims.workflow_ref)return false;
  if(![payload.iat,payload.nbf,payload.exp].every(Number.isSafeInteger)||payload.exp<=now||payload.nbf>now+30||payload.iat>now+30||payload.iat<now-600||payload.exp<=payload.iat||payload.exp-payload.iat>600)return false;
  const result=await fetcher(issuer+'/.well-known/jwks',{redirect:'error',signal:AbortSignal.timeout(5000)});
  if(!result.ok)return false;
  const jwks=await result.json();if(!Array.isArray(jwks.keys)||jwks.keys.length>30)return false;
  const keys=jwks.keys.filter(k=>k.kid===head.kid&&k.kty==='RSA'&&(!k.alg||k.alg==='RS256')&&(!k.use||k.use==='sig'));
  if(keys.length!==1)return false;
  const key=createPublicKey({key:keys[0],format:'jwk'});
  if(key.asymmetricKeyType!=='rsa'||key.asymmetricKeyDetails.modulusLength<2048)return false;
  return verify('RSA-SHA256',Buffer.from(h+'.'+p),key,Buffer.from(s,'base64url'));
 }catch{return false}
}
module.exports={authenticate,claims};
