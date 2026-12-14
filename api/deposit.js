const {randomBytes} = require('node:crypto');
const {Address,amount,comment,db,history,decode,endpoint} = require('../lib/ton');

const configured = 'UQA_4SHKe8pIALeQZU7K8LF5LdlU2c8Wc8Q0wYpZfA4vxGhc';
const wallet = Address.parse(configured);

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
    if (addr.workChain!==0 || addr.equals(wallet) || addr.toRawString()!==body.destination)
      return fail('Choose a different mainnet wallet.');
    const dest=addr.toString({bounceable:false});
    const result=await db('rpc/tonbay_reserve','POST',{uid,nano,dest,ref:require('node:crypto').randomUUID()});
    if (result!=='queued') return fail(result==='pending'?'Withdrawal already pending.':'Insufficient TON.');
    return res.json({result});
  }
  if (['cancelWithdrawal','verifyWithdrawal'].includes(body.action)) {
    if (typeof body.id!=='string'||!/^[a-f0-9-]{36}$/.test(body.id)) return fail('Invalid reference.');
    const path='tonbay_payouts?id=eq.'+body.id+'&telegram_id=eq.'+uid;
    if (body.action==='cancelWithdrawal') {
      const [row]=await db(path+'&status=eq.queued','PATCH',{status:'cancelled'});
      return row?res.json({result:'cancelled'}):fail('Already processed. Refresh history.');
    }
    const [p]=await db(path+'&status=eq.signing');
    if (!p) return fail('Refresh history.');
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
    await db(path+'&status=eq.signing','PATCH',{status:'paid',tx_hash:paid.hash});
    return res.json({result:'verified'});
  }
  const state = await db('rpc/tonbay_topup_state','POST',{uid});
  const latest = await readiness(state).catch(()=>null);
  const enabled = Boolean(latest);
  if (body.action === 'state') return res.json({nano:state.nano,pending:state.pending,enabled});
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
