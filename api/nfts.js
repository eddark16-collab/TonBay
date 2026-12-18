'use strict';
// Only authenticated Telegram users may consume the app's TON API quota.
const {Address,db}=require('../lib/ton');
const verify=require('../lib/telegram');
const {admit}=require('../lib/protection');
const {readTon}=require('../lib/ton-read-retry');
module.exports=async function handler(req,res){
 res.setHeader('Cache-Control','no-store');
 if(req.method!=='GET')return res.status(405).json({error:'Method not allowed'});
 const user=verify(req.headers?.['x-telegram-init-data']);
 if(!Number.isSafeInteger(user?.id)||user.id<=0)return res.status(401).json({error:'Reopen in Telegram.'});
 let address;
 try{if(typeof req.query?.address!=='string'||req.query.address.length>128)throw Error();address=Address.parse(req.query.address.trim()).toRawString();}
 catch{return res.status(400).json({error:'Invalid TON wallet address.'});}
 if(!process.env.TONAPI_KEY)return res.status(503).json({error:'NFT service unavailable.'});
 if(!await admit(db,user.id,'gift-read',res))return;
 try{
  const response=await readTon('https://tonapi.io/v2/accounts/'+encodeURIComponent(address)+'/nfts?limit=50&indirect_ownership=true',{
   headers:{Authorization:'Bearer '+process.env.TONAPI_KEY},signal:AbortSignal.timeout(8000)});
  if(!response.ok)return res.status(502).json({error:'Could not load wallet NFTs.'});
  return res.status(200).json(await response.json());
 }catch{return res.status(503).json({error:'NFT service unavailable.'});}
};
