const {readTon}=require('./ton-read-retry');
const {db}=require('./ton');
const {telegram}=require('./gifts');
const uuid=x=>typeof x==='string' && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(x);
let botName;
async function inviteLink(code){
 if(!botName) botName=(await telegram('getMe',{})).username;
 if(!/^\w+$/.test(botName)) throw Error('Unknown bot');
 return 'https://t.me/'+botName+'?startapp=ref_'+code;
}
async function community(body,person,res){
 const {action,id,side,period}=body;
 const fail=()=>res.status(400).json({error:'Invalid selection.'});
 if(action==='board'){
  if(!['all','buyers','sellers'].includes(side)||!['week','month'].includes(period)) return fail();
  return res.json(await db('rpc/tb_board','POST',{period_name:period,side}));
 }
 if(action==='hub'){
  const param=new URLSearchParams(body.initData).get('start_param')||'';
  const invitation=param.startsWith('ref_')&&uuid(param.slice(4))?param.slice(4):null;
  await db('rpc/tb_join','POST',{person,invitation});
 }else if(action==='favorite'||action==='favoriteFast'){
  if(!uuid(id)||typeof body.on!=='boolean') return fail();
  if(body.on) await db('tb_favorites','POST',{uid:person,gift:id},'resolution=ignore-duplicates,return=representation');
  else await db('tb_favorites?uid=eq.'+person+'&gift=eq.'+id,'DELETE');
  if(action==='favoriteFast')return res.json({saved:true,on:body.on});
 }else if(action==='alerts'){
  if(typeof body.on!=='boolean') return fail();
  await db('tb_members?uid=eq.'+person,'PATCH',{alerts:body.on});
 }else return fail();
 const hub=await db('rpc/tb_hub','POST',{person});
 let volume=null;
 try{let total=0n;for(let offset=0;;offset+=500){const rows=await db('tonbay_trades?select=price,buyer,seller&or=(buyer.eq.'+person+',seller.eq.'+person+')&order=offer.asc&limit=500&offset='+offset);if(!Array.isArray(rows))throw Error();for(const row of rows)if(String(row.buyer)!==String(row.seller))total+=BigInt(row.price);if(rows.length<500)break;}volume=total.toString();}catch{}
 const feeBps=await db('rpc/tb_fee_bps','POST',{person});
 return res.json({...hub,volume,feeBps,link:await inviteLink(hub.code).catch(()=>null)});
}
async function flush(){
 try {
  const rows=await db('rpc/tb_batch','POST',{});
  await Promise.allSettled(rows.map(async row=>{
   await require('./bot').notify(row);
   await db('tb_alerts?id=eq.'+row.id,'PATCH',{sent:new Date().toISOString()});
  }));
 }catch{ /* A later authenticated visit retries outstanding notifications. */ }
}
async function walletBalance(wallet){
 try{
  const r=await readTon('https://tonapi.io/v2/blockchain/accounts/'+encodeURIComponent(wallet.toRawString()),{
   headers:{Authorization:'Bearer '+process.env.TONAPI_KEY},signal:AbortSignal.timeout(4000)});
  if(r.ok){
   const a=await r.json();
   if(a.address===wallet.toRawString()&&Number.isSafeInteger(a.balance)&&a.balance>=0) return String(a.balance);
  }
 }catch{}
 return null;
}
async function reserveBalances(wallet){
 const {HOT_WALLET,hasAutoSchema}=require('./auto-payout-config');
 // Never count a candidate wallet before the owner has configured its source.
 if(!hasAutoSchema())return {walletNano:await walletBalance(wallet)};
 const [config]=await db('gb_auto_payout_config?singleton=eq.true');
 if(config?.source_raw===null&&config.enabled===false)return {walletNano:await walletBalance(wallet)};
 const hot=require('./ton').Address.parse(HOT_WALLET);
 if(hot.equals(wallet)||config?.source_raw!==hot.toRawString())return {walletNano:null};
 const [treasuryNano,hotNano]=await Promise.all([walletBalance(wallet),walletBalance(hot)]);
 const walletNano=treasuryNano===null||hotNano===null?null:String(BigInt(treasuryNano)+BigInt(hotNano));
 return {walletNano,treasuryNano,hotNano};
}
async function reserves(actor,wallet){
 const [data,balances]=await Promise.all([db('rpc/tb_reserves','POST',{actor}),reserveBalances(wallet)]);
 return {...data,...balances};
}
module.exports={community,flush,reserves,reserveBalances,walletBalance,uuid};
