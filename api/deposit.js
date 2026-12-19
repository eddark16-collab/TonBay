const {randomBytes} = require('node:crypto');
const {Address,amount,comment,db,history,decode,matches,endpoint} = require('../lib/ton');

const configured = require('../lib/receiver');
const wallet = Address.parse(configured);
const {HOT_WALLET,hasAutoSchema}=require('../lib/auto-payout-config');
const hotWallet=Address.parse(HOT_WALLET);

async function readiness(state) {
  if (state.receiver !== configured || !process.env.TONAPI_KEY ||
      process.env.TONBAY_DEPOSITS_ENABLED === 'false') return null;
  const [latest] = await history(wallet,'limit=1&sort_order=desc');
  if (latest?.end_status !== 'active') return null;
  const tx = decode(latest);
  if (tx.endStatus !== 'active' || tx.address !== BigInt('0x'+wallet.hash.toString('hex'))) return null;
  return tx;
}

const handle = endpoint(async (body,uid,res) => {
  const fail=error=>res.status(400).json({error});
  const admin=uid===8176178257;
  const payout=(proof=null)=>db('rpc/tb_payout','POST',{actor:uid,ref:body.id,op:body.action,proof});
  if(body.action==='autoPayoutRecovery'){
    if(!admin)return res.status(403).json({error:'Admin access required.'});
    if(body.confirmed!==true||typeof body.id!=='string')return fail('Confirm recovery of an unsent withdrawal.');
    try{return res.json(await require('../lib/auto-payout-recovery').recoverUnsealed(body.id));}
    catch{return res.status(409).json({error:'Recovery not verified. Keep automatic withdrawals paused; do not resend.'});}
  }
  if(body.action==='autoPayoutControl'){
    if(!admin)return res.status(403).json({error:'Admin access required.'});
    if(['enable','activate'].includes(body.operation)&&body.betaAccessRevoked!==true)return fail('Revoke beta signing access first.');
    if(body.operation==='activate'&&(body.wallet!==HOT_WALLET||body.acceptNetworkFee!==true))
      return fail('Confirm the dedicated wallet and network fee.');
    const outcome=await require('../lib/auto-payout-job').control(body.operation);
    return outcome.error?fail(outcome.error):res.json(outcome);
  }
  if(body.action==='reserves'){
    if(!admin) return res.status(403).json({error:'Admin access required.'});
    return res.json(await require('../lib/community').reserves(uid,wallet));
  }
  if (['dashboard','claimPayout','declinePayout','checkPayout'].includes(body.action)) {
    if (!admin) return res.status(403).json({error:'Admin access required.'});
    if (body.action==='dashboard') {
      const {page=0,payoutPage=0,search=''}=body;
      if (![page,payoutPage].every(n=>Number.isInteger(n)&&n>=0&&n<1000000) ||
        typeof search!=='string'||!/^\d{0,19}$/.test(search)) return fail('Invalid search or page.');
      const stats=await db('rpc/tonbay_dashboard','POST',{actor:uid,page_no:page,payout_page:payoutPage,search_id:search});
      const ids=stats.payouts.filter(p=>p.status==='signing').map(p=>p.id);
      if(hasAutoSchema()&&ids.length){
        const attempts=await db('gb_auto_payout_attempts?select=payout_id&payout_id=in.('+ids.join(',')+')');
        const automated=new Set(attempts.map(a=>a.payout_id));
        for(const p of stats.payouts)p.automated=automated.has(p.id);
      }
      if(hasAutoSchema())stats.automation=await require('../lib/auto-payout-job').status().catch(()=>({unavailable:true}));
      return res.json({...stats,source:wallet.toRawString(),wallet:configured});
    }
    if (typeof body.id!=='string'||!/^[a-f0-9-]{36}$/.test(body.id)) return fail('Invalid request.');
    if (body.action!=='checkPayout') {
      const claim=body.action==='claimPayout';
      if(claim && body.source!==wallet.toRawString()) return fail('Connect the receiving wallet.');
      const [p]=await payout();
      if(!p) return fail('Request changed. Refresh the queue.');
      if(!claim) return res.json({result:'cancelled'});
      return res.json({message:{address:p.destination,amount:String(p.amount),
        payload:comment('TBOUT-'+p.id).toBoc().toString('base64')}});
    }
  }
  if (body.action==='adminProReport'||body.action==='adminProAction') {
    return require('../lib/admin-pro').adminPro(body,uid,res,db,require('../lib/auto-payout-config').production);
  }
  if (body.action==='adminUserAvatar') {
    if(!admin)return res.status(403).json({error:'Admin access required.'});
    const photos=require('../lib/admin-avatar');
    const target=body.target;
    if(!photos.validId(target))return fail('Invalid Telegram ID.');
    const stats=await db('rpc/tonbay_dashboard','POST',{actor:uid,page_no:0,payout_page:0,search_id:target});
    if(!stats?.members?.some(m=>String(m.id)===target))return res.status(404).json({error:'User not found.'});
    return res.json({id:target,photo:await photos.avatar(target)});
  }
  if (body.action==='adminUserProfile') {
    if(!admin)return res.status(403).json({error:'Admin access required.'});
    const target=body.target;
    if(typeof target!=='string'||!/^[1-9]\d{0,15}$/.test(target)||!Number.isSafeInteger(Number(target)))return fail('Invalid Telegram ID.');
    try{
      const stats=await db('rpc/tonbay_dashboard','POST',{actor:uid,page_no:0,payout_page:0,search_id:target});
      const m=stats?.members?.find(row=>String(row.id)===target);
      if(!m)return res.status(404).json({error:'User not found.'});
      const [accounts,members,gifts,historyRows,insights,extra]=await Promise.all([
        db('tonbay_users?select=created_at&telegram_id=eq.'+target+'&limit=1'),
        db('tb_members?select=joined&uid=eq.'+target+'&limit=1'),
        db('tonbay_gifts?select=slug,delivery,offer&owner_id=eq.'+target+'&delivery=neq.delivered&order=slug.asc,id.asc&limit=21'),
        db('rpc/tonbay_history','POST',{uid:Number(target),skip_rows:0}),
        db('rpc/gb_admin_user_insights','POST',{actor:uid,target:Number(target)}).catch(()=>null),
        db('rpc/gb_admin_pro_report','POST',{actor:uid,section:'user',params:{target}}).catch(()=>null)
      ]);
      return res.json({id:target,username:typeof m.username==='string'?m.username:null,nano:String(m.nano),giftCount:m.gifts,
        joined:members[0]?.joined||accounts[0]?.created_at||null,
        gifts:gifts.slice(0,20).map(g=>({slug:g.slug,status:g.delivery==='stored'?(g.offer?'listed':'stored'):g.delivery})),
        moreGifts:gifts.length>20,insights,extra,
        history:historyRows.slice(0,20).map(h=>({at:h.at_time,kind:h.kind,status:h.status,nano:(typeof h.delta==='string'&&/^-?\d+$/.test(h.delta))||Number.isSafeInteger(h.delta)?String(h.delta):null}))
      });
    }catch{return res.status(503).json({error:'User profile unavailable. Try again.'});}
  }
  if (body.action==='history') {
    const skip_rows=body.offset??0;
    if (!Number.isSafeInteger(skip_rows)||skip_rows<0) return fail('Invalid page.');
    return res.json(await db('rpc/tonbay_history','POST',{uid,skip_rows}));
  }
  if (body.action==='withdraw') {
    const nano=amount(body.amount);
    if (!nano) return fail('Enter 0.1–10000 TON.');
    let addr;
    try { addr=Address.parseRaw(body.destination); } catch { return fail('Connect a TON wallet.'); }
    if (addr.workChain!==0 || addr.equals(wallet) || addr.equals(hotWallet) || addr.toRawString()!==body.destination)
      return fail('Choose a different mainnet wallet.');
    const dest=addr.toString({bounceable:false});
    const result=await db('rpc/tonbay_reserve','POST',{uid,nano,dest,ref:require('node:crypto').randomUUID()});
    if (result!=='queued') return fail(result==='pending'?'Withdrawal already pending.':'Insufficient TON.');
    return res.json({result});
  }
  if (['cancelWithdrawal','verifyWithdrawal','checkPayout'].includes(body.action)) {
    if (typeof body.id!=='string'||!/^[a-f0-9-]{36}$/.test(body.id)) return fail('Invalid reference.');
    const path='tonbay_payouts?id=eq.'+body.id+(body.action==='checkPayout'?'':'&telegram_id=eq.'+uid);
    if (body.action==='cancelWithdrawal') {
      const [row]=await payout();
      return row?res.json({result:'cancelled'}):fail('Already processed. Refresh history.');
    }
    const [p]=await db(path+'&status=eq.signing');
    if (!p) return fail('Refresh history.');
    // Authorization and payout ownership were checked before looking up the attempt.
    const [attempt]=hasAutoSchema()?await db('gb_auto_payout_attempts?payout_id=eq.'+p.id):[];
    if(attempt){
      if(attempt.source_raw!==hotWallet.toRawString()||attempt.claimed_at!==p.claimed_at||
        attempt.destination!==p.destination||String(attempt.amount)!==String(p.amount)||String(attempt.telegram_id)!==String(p.telegram_id))
        return fail('Payout details require manual reconciliation.');
      const result=await require('../lib/auto-payout-reconcile').reconcile(attempt);
      return result.confirmed?res.json({result:'verified'}):fail('Payment not verified yet. Check again later.');
    }
    const addr=Address.parse(p.destination);
    const rows=await history(addr,'limit=100&sort_order=desc');
    const paid=rows.find(row=>{
      if (!row.success||row.aborted||!row.block||row.utime>Date.now()/1000-30||
          row.account?.address!==addr.toRawString()||row.in_msg?.source?.address!==wallet.toRawString()) return false;
      const tx=decode(row);
      return tx.inMessage?.info.src?.equals(wallet) && matches(tx,{
        recipient:addr.toRawString(),amount_nano:p.amount,after_lt:'0',memo:'TBOUT-'+p.id
      });
    });
    if (!paid) return fail('Payment not verified yet. Check again later.');
    const [saved]=await payout(paid.hash);
    if (!saved) return fail('Refresh payout status.');
    return res.json({result:'verified'});
  }
  if (!await require('../lib/protection').admit(db,uid,body.action==='state'?'ton-state':'ton-create',res)) return;
  const state = await db('rpc/tonbay_topup_state','POST',{uid});
  const latest = await readiness(state).catch(()=>null);
  const enabled = Boolean(latest);
  if (body.action === 'state') return res.json({nano:state.nano,pending:state.pending,enabled,admin});
  if (!enabled) return res.status(503).json({error:'Receiving wallet or deposits not active.'});
  const nano = amount(body.amount);
  if (!nano) return res.status(400).json({error:'Enter 0.1–10000 TON, up to 9 decimals.'});
  if (state.pending.some(p=>Date.parse(p.created_at)>Date.now()-15000))
    return res.status(429).json({error:'Check your last payment before trying again.'});
  const memo = 'TONBAY-'+randomBytes(16).toString('hex');
  const [row] = await db('tonbay_topups','POST',{
    telegram_id:uid,amount_nano:nano,recipient:wallet.toRawString(),
    after_lt:latest.lt.toString(),memo
  });
  if (!row?.id || row.memo !== memo) throw Error('Request not saved');
  res.json({id:row.id,message:{address:wallet.toString({bounceable:false}),
    amount:nano,payload:comment(memo).toBoc().toString('base64')}});
});

// Public availability only. No account, key or balance is exposed.
module.exports = async (req,res) => {
  if (req.method !== 'GET') return handle(req,res);
  res.setHeader('Cache-Control','public, s-maxage=60');
  try {
    const state = await db('rpc/tonbay_topup_state','POST',{uid:0});
    const active = Boolean(await readiness(state).catch(()=>null)) && Boolean(process.env.TELEGRAM_BOT_TOKEN);
    res.json({ledger:state.receiver === configured,active});
  } catch {
    res.json({ledger:false,active:false});
  }
};
